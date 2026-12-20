use axum::{
    extract::State,
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::json;

use crate::{
    core::{
        auth::{
            is_admin_authorized, is_https_request, require_admin, SESSION_COOKIE_NAME,
        },
        security::{sign_admin_session, verify_admin_token},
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
        .route("/api/admin/login", post(admin_login))
        .route("/api/admin/logout", post(admin_logout))
        .route("/api/admin/me", get(admin_me))
        .route("/api/admin/overview", get(admin_overview))
        .route("/api/admin/logs", get(list_logs))
}

#[derive(Deserialize)]
struct LoginReq {
    admin_token: String,
}

async fn admin_login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<LoginReq>,
) -> impl IntoResponse {
    if !verify_admin_token(&state.config.admin_token, Some(req.admin_token.trim())) {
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

    let secure_attr = if is_https_request(&headers, &state) {
        "; Secure"
    } else {
        ""
    };
    let cookie = format!(
        "{SESSION_COOKIE_NAME}={session_val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800{secure_attr}"
    );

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
    if is_admin_authorized(&headers, &state) {
        (StatusCode::OK, Json(json!({ "authenticated": true })))
    } else {
        (StatusCode::UNAUTHORIZED, Json(json!({ "authenticated": false })))
    }
}

async fn admin_overview(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state) {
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
    if let Err(err) = require_admin(&headers, &state) {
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
