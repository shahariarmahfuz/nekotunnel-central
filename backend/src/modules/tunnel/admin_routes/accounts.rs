use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use serde_json::json;

use crate::{
    core::{audit::record_audit, auth::require_admin, state::AppState},
    modules::tunnel::{
        models::{RailwayAccountDto, RailwayAccountSecret},
        railway::{fetch_whoami, prepare_account_auth, spawn_railway_cli_login},
    },
};

pub async fn list_accounts(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    match sqlx::query_as::<_, RailwayAccountDto>(
        r#"
        SELECT id, label, workspace, auth_mode, railway_user, status, last_checked_at, created_at, updated_at
        FROM railway_accounts
        ORDER BY created_at DESC
        "#,
    )
    .fetch_all(&state.pool)
    .await
    {
        Ok(accounts) => (StatusCode::OK, Json(json!({ "accounts": accounts }))).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": e.to_string() })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
pub struct StartCliLoginReq {
    label: String,
    workspace: Option<String>,
}

pub async fn start_account_login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<StartCliLoginReq>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let label = req.label.trim().to_string();
    if label.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "detail": "label is required" })),
        )
            .into_response();
    }

    let workspace = req.workspace.unwrap_or_default().trim().to_string();
    let job_id = spawn_railway_cli_login(
        state.pool.clone(),
        state.config.clone(),
        state.login_jobs.clone(),
        label,
        workspace,
    );

    (StatusCode::ACCEPTED, Json(json!({ "job_id": job_id }))).into_response()
}

pub async fn get_account_login_status(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(job_id): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let map = state.login_jobs.read().await;
    match map.get(&job_id) {
        Some(job) => (StatusCode::OK, Json(json!(job))).into_response(),
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "login job not found" })),
        )
            .into_response(),
    }
}

pub async fn verify_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let acct = match sqlx::query_as::<_, RailwayAccountSecret>(
        "SELECT id, label, workspace, api_token_cipher FROM railway_accounts WHERE id = $1",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await
    {
        Ok(Some(a)) => a,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "detail": "account not found" })),
            )
                .into_response()
        }
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "detail": e.to_string() })),
            )
                .into_response()
        }
    };

    let auth = match prepare_account_auth(&state.config, &acct) {
        Ok(a) => a,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "detail": e })),
            )
                .into_response()
        }
    };

    match fetch_whoami(&state.config.railway_cli_path, &auth).await {
        Ok(who) => {
            let _ = sqlx::query(
                "UPDATE railway_accounts SET railway_user = $1, last_checked_at = NOW(), updated_at = NOW() WHERE id = $2",
            )
            .bind(&who)
            .bind(&id)
            .execute(&state.pool)
            .await;
            (StatusCode::OK, Json(json!({ "ok": true, "railway_user": who }))).into_response()
        }
        Err(e) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": e }))).into_response(),
    }
}

pub async fn toggle_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let row = sqlx::query_scalar::<_, String>(
        r#"
        UPDATE railway_accounts
        SET status = CASE WHEN status = 'active' THEN 'disabled' ELSE 'active' END,
            updated_at = NOW()
        WHERE id = $1
        RETURNING label || ':' || status
        "#,
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await;

    match row {
        Ok(Some(info)) => {
            let _ = record_audit(&state.pool, "admin", "railway_account_toggled", Some(&info)).await;
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "account not found" })),
        )
            .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": e.to_string() })),
        )
            .into_response(),
    }
}

pub async fn delete_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let res = sqlx::query("DELETE FROM railway_accounts WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await;

    match res {
        Ok(r) if r.rows_affected() > 0 => {
            let _ = record_audit(&state.pool, "admin", "railway_account_deleted", Some(&id)).await;
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }
        Ok(_) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "account not found" })),
        )
            .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": e.to_string() })),
        )
            .into_response(),
    }
}

