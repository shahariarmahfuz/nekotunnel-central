use axum::{
    extract::State,
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::json;

use crate::{
    core::{
        audit::record_audit,
        auth::{
            get_stored_admin_token_hash, is_admin_authorized, is_https_request, require_admin,
            set_initial_admin_token_db, update_admin_token_db, verify_admin_token_db,
            ADMIN_TOKEN_SETTING_KEY, SESSION_COOKIE_NAME,
        },
        security::{admin_hash_algorithm, sign_admin_session},
        state::AppState,
    },
    modules::{
        services::registry::list_services_for_admin,
        tunnel::{
            models::{AuditLogDto, OverviewCounts},
            railway::check_railway_cli_available,
        },
    },
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/admin/setup-status", get(setup_status))
        .route("/api/admin/setup", post(admin_setup))
        .route("/api/admin/login", post(admin_login))
        .route("/api/admin/logout", post(admin_logout))
        .route("/api/admin/me", get(admin_me))
        .route("/api/admin/auth/info", get(admin_auth_info))
        .route("/api/admin/auth/change-token", post(change_admin_token))
        .route("/api/admin/overview", get(admin_overview))
        .route("/api/admin/logs", get(list_logs))
}

#[derive(Deserialize)]
struct LoginReq {
    admin_token: String,
}

#[derive(Deserialize)]
struct SetupReq {
    admin_token: String,
}

#[derive(Deserialize)]
struct ChangeTokenReq {
    current_token: String,
    new_token: String,
}

fn build_session_cookie(headers: &HeaderMap, state: &AppState, session_val: &str) -> String {
    let secure_attr = if is_https_request(headers, state) {
        "; Secure"
    } else {
        ""
    };
    format!(
        "{SESSION_COOKIE_NAME}={session_val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800{secure_attr}"
    )
}

async fn setup_status(State(state): State<AppState>) -> impl IntoResponse {
    match get_stored_admin_token_hash(&state.pool).await {
        Ok(existing) => (
            StatusCode::OK,
            Json(json!({ "needs_setup": existing.is_none() })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": err.to_string() })),
        )
            .into_response(),
    }
}

async fn admin_setup(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SetupReq>,
) -> impl IntoResponse {
    let token = req.admin_token.trim();
    if token.len() < 8 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "detail": "Admin token must be at least 8 characters long." })),
        )
            .into_response();
    }

    match set_initial_admin_token_db(&state.pool, token).await {
        Ok(true) => {
            let _ = record_audit(
                &state.pool,
                "admin",
                "admin.token_initialized",
                Some("Stored admin token hash in PostgreSQL app_settings"),
            )
            .await;

            let Ok(session_val) = sign_admin_session(&state.config.app_secret) else {
                return (
                    StatusCode::OK,
                    Json(json!({ "ok": true })),
                )
                    .into_response();
            };

            let cookie = build_session_cookie(&headers, &state, &session_val);
            (
                StatusCode::CREATED,
                [(header::SET_COOKIE, cookie)],
                Json(json!({ "ok": true })),
            )
                .into_response()
        }
        Ok(false) => (
            StatusCode::CONFLICT,
            Json(json!({ "detail": "Admin token is already configured in the database." })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": err.to_string() })),
        )
            .into_response(),
    }
}

async fn admin_login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<LoginReq>,
) -> impl IntoResponse {
    let has_token = match get_stored_admin_token_hash(&state.pool).await {
        Ok(v) => v.is_some(),
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "detail": err.to_string() })),
            )
                .into_response();
        }
    };

    if !has_token {
        return (
            StatusCode::CONFLICT,
            Json(json!({
                "detail": "No admin token exists yet. Complete first-time setup to create one.",
                "needs_setup": true
            })),
        )
            .into_response();
    }

    if !verify_admin_token_db(&state.pool, &state.config.app_secret, Some(req.admin_token.trim()))
        .await
    {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "detail": "Wrong admin token" })),
        )
            .into_response();
    }

    let Ok(session_val) = sign_admin_session(&state.config.app_secret) else {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": "failed to create session" })),
        )
            .into_response();
    };

    let cookie = build_session_cookie(&headers, &state, &session_val);
    (
        StatusCode::OK,
        [(header::SET_COOKIE, cookie)],
        Json(json!({ "ok": true })),
    )
        .into_response()
}

async fn admin_logout(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    let secure_attr = if is_https_request(&headers, &state) {
        "; Secure"
    } else {
        ""
    };
    let cookie = format!(
        "{SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure_attr}"
    );
    (
        StatusCode::OK,
        [(header::SET_COOKIE, cookie)],
        Json(json!({ "ok": true })),
    )
}

async fn admin_me(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    if is_admin_authorized(&headers, &state).await {
        (StatusCode::OK, Json(json!({ "authenticated": true })))
    } else {
        (StatusCode::UNAUTHORIZED, Json(json!({ "authenticated": false })))
    }
}

async fn admin_auth_info(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let row = sqlx::query_as::<_, (String, DateTime<Utc>)>(
        "SELECT value, updated_at FROM app_settings WHERE key = $1",
    )
    .bind(ADMIN_TOKEN_SETTING_KEY)
    .fetch_optional(&state.pool)
    .await
    .ok()
    .flatten();

    let (algorithm, updated_at) = match row {
        Some((hash, ts)) => (admin_hash_algorithm(&hash), Some(ts)),
        None => ("none", None),
    };

    (
        StatusCode::OK,
        Json(json!({
            "storage": "postgresql",
            "table": "app_settings",
            "key": ADMIN_TOKEN_SETTING_KEY,
            "algorithm": algorithm,
            "updated_at": updated_at,
        })),
    )
        .into_response()
}

async fn change_admin_token(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ChangeTokenReq>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let new_token = req.new_token.trim();
    if new_token.len() < 8 {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "detail": "New admin token must be at least 8 characters long." })),
        )
            .into_response();
    }

    if !verify_admin_token_db(
        &state.pool,
        &state.config.app_secret,
        Some(req.current_token.trim()),
    )
    .await
    {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "detail": "Current admin token is incorrect." })),
        )
            .into_response();
    }

    if let Err(err) = update_admin_token_db(&state.pool, new_token).await {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": err })),
        )
            .into_response();
    }

    let _ = record_audit(
        &state.pool,
        "admin",
        "admin.token_rotated",
        Some("Updated Argon2id admin_token_hash in PostgreSQL app_settings"),
    )
    .await;

    (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
}

async fn admin_overview(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let accounts = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM railway_accounts")
        .fetch_one(&state.pool)
        .await
        .unwrap_or(0);
    let users = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM users")
        .fetch_one(&state.pool)
        .await
        .unwrap_or(0);
    let total_slots = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM slots")
        .fetch_one(&state.pool)
        .await
        .unwrap_or(0);
    let free_slots = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM slots WHERE status = 'free'")
        .fetch_one(&state.pool)
        .await
        .unwrap_or(0);
    let busy_slots = sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM slots WHERE status = 'busy'")
        .fetch_one(&state.pool)
        .await
        .unwrap_or(0);
    let pending_slots =
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM slots WHERE status = 'tcp_pending'")
            .fetch_one(&state.pool)
            .await
            .unwrap_or(0);
    let deploying_slots =
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM slots WHERE status = 'deploying'")
            .fetch_one(&state.pool)
            .await
            .unwrap_or(0);
    let failed_slots =
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM slots WHERE status = 'failed'")
            .fetch_one(&state.pool)
            .await
            .unwrap_or(0);
    let active_sessions =
        sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM sessions WHERE status = 'active'")
            .fetch_one(&state.pool)
            .await
            .unwrap_or(0);

    let logs = sqlx::query_as::<_, AuditLogDto>(
        "SELECT id, actor, action, details, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 20",
    )
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    let services = list_services_for_admin(&state).await.unwrap_or_default();
    let total_service_requests: i64 = services.iter().map(|s| s.total_requests).sum();
    let enabled_services = services.iter().filter(|s| s.enabled).count() as i64;

    let railway_cli = check_railway_cli_available(&state.config.railway_cli_path).await;

    let counts = OverviewCounts {
        accounts,
        users,
        total_slots,
        free_slots,
        busy_slots,
        pending_slots,
        deploying_slots,
        failed_slots,
        active_sessions,
    };

    (
        StatusCode::OK,
        Json(json!({
            "counts": counts,
            "services": services,
            "service_summary": {
                "total": services.len() as i64,
                "enabled": enabled_services,
                "total_requests": total_service_requests,
            },
            "logs": logs,
            "system": {
                "railway_cli": railway_cli,
                "session_ttl_seconds": state.config.session_ttl_seconds,
                "tcp_internal_port": state.config.tcp_internal_port,
                "frp_version": state.config.frp_version,
            }
        })),
    )
        .into_response()
}

async fn list_logs(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let logs = sqlx::query_as::<_, AuditLogDto>(
        "SELECT id, actor, action, details, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 100",
    )
    .fetch_all(&state.pool)
    .await;

    match logs {
        Ok(items) => (StatusCode::OK, Json(json!({ "logs": items }))).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": err.to_string() })),
        )
            .into_response(),
    }
}
