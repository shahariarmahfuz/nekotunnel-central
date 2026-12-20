use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

use crate::{
    core::{
        audit::record_audit,
        auth::require_admin,
        security::encrypt_secret,
        state::AppState,
    },
    modules::tunnel::{
        models::{RailwayAccountSecret, SlotDto, SlotSecretRow},
        railway::{
            create_and_deploy_slot, inspect_slot_railway, random_frp_token,
            redeploy_slot_railway, refresh_slot_tcp,
        },
    },
};

pub async fn list_slots(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    match sqlx::query_as::<_, SlotDto>(
        r#"
        SELECT s.id, s.railway_account_id, a.label AS account_label,
               s.project_name, s.project_id, s.service_name,
               s.server_addr, s.server_port, s.remote_port,
               s.status, s.current_session_id, s.last_error,
               s.last_used_at, s.created_at, s.updated_at
        FROM slots s
        LEFT JOIN railway_accounts a ON a.id = s.railway_account_id
        ORDER BY s.created_at DESC
        "#,
    )
    .fetch_all(&state.pool)
    .await
    {
        Ok(slots) => (StatusCode::OK, Json(json!({ "slots": slots }))).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": e.to_string() })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
pub struct ManualSlotReq {
    project_name: String,
    server_addr: String,
    server_port: i32,
    frp_token: Option<String>,
    service_name: Option<String>,
    remote_port: Option<i32>,
}

pub async fn add_manual_slot(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ManualSlotReq>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let project_name = req.project_name.trim();
    let server_addr = req.server_addr.trim();
    if project_name.is_empty() || server_addr.is_empty() || !(1..=65535).contains(&req.server_port)
    {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "detail": "valid project_name, server_addr, and server_port are required" })),
        )
            .into_response();
    }

    let frp_token = req
        .frp_token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .unwrap_or_else(random_frp_token);

    let cipher = match encrypt_secret(&state.config.encryption_key, &frp_token) {
        Ok(c) => c,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "detail": e })),
            )
                .into_response()
        }
    };

    let service_name = req
        .service_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("final");
    let remote_port = req.remote_port.unwrap_or(6000);
    let id = Uuid::new_v4().to_string();

    let res = sqlx::query(
        r#"
        INSERT INTO slots (id, project_name, service_name, server_addr, server_port, frp_token_cipher, remote_port, status, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'free', NOW(), NOW())
        "#,
    )
    .bind(&id)
    .bind(project_name)
    .bind(service_name)
    .bind(server_addr)
    .bind(req.server_port)
    .bind(&cipher)
    .bind(remote_port)
    .execute(&state.pool)
    .await;

    if let Err(e) = res {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": e.to_string() })),
        )
            .into_response();
    }

    let _ = record_audit(
        &state.pool,
        "admin",
        "manual_slot_added",
        Some(&format!("{server_addr}:{}", req.server_port)),
    )
    .await;

    (
        StatusCode::CREATED,
        Json(json!({ "id": id, "frp_token": frp_token })),
    )
        .into_response()
}

#[derive(Deserialize)]
pub struct CreateSlotsReq {
    account_id: String,
    count: Option<u8>,
}

pub async fn create_railway_slots(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateSlotsReq>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let account = match sqlx::query_as::<_, RailwayAccountSecret>(
        r#"
        SELECT id, label, workspace, api_token_cipher
        FROM railway_accounts
        WHERE id = $1 AND status = 'active'
        "#,
    )
    .bind(req.account_id.trim())
    .fetch_optional(&state.pool)
    .await
    {
        Ok(Some(acct)) => acct,
        Ok(None) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "detail": "Invalid or disabled Railway account" })),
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

    let count = req.count.unwrap_or(1).clamp(1, 5);
    let pool = state.pool.clone();
    let config = state.config.clone();

    tokio::spawn(async move {
        for _ in 0..count {
            if let Err(err) = create_and_deploy_slot(&pool, &config, &account).await {
                tracing::error!("slot deployment failed: {err}");
            }
        }
    });

    (
        StatusCode::ACCEPTED,
        Json(json!({ "ok": true, "queued": count })),
    )
        .into_response()
}

pub async fn refresh_slot(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let slot = match sqlx::query_as::<_, SlotSecretRow>(
        r#"
        SELECT id, railway_account_id, project_name, project_id, service_name,
               server_addr, server_port, frp_token_cipher, remote_port
        FROM slots
        WHERE id = $1
        "#,
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await
    {
        Ok(Some(s)) => s,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "detail": "slot not found" })),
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

    let account = if let Some(ref acct_id) = slot.railway_account_id {
        sqlx::query_as::<_, RailwayAccountSecret>(
            "SELECT id, label, workspace, api_token_cipher FROM railway_accounts WHERE id = $1",
        )
        .bind(acct_id)
        .fetch_optional(&state.pool)
        .await
        .ok()
        .flatten()
    } else {
        None
    };

    match refresh_slot_tcp(&state.pool, &state.config, &slot, account.as_ref()).await {
        Ok(()) => (StatusCode::OK, Json(json!({ "ok": true }))).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response(),
    }
}

pub async fn inspect_slot(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let slot = match sqlx::query_as::<_, SlotSecretRow>(
        r#"
        SELECT id, railway_account_id, project_name, project_id, service_name,
               server_addr, server_port, frp_token_cipher, remote_port
        FROM slots
        WHERE id = $1
        "#,
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await
    {
        Ok(Some(s)) => s,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "detail": "slot not found" })),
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

    let account = if let Some(ref acct_id) = slot.railway_account_id {
        sqlx::query_as::<_, RailwayAccountSecret>(
            "SELECT id, label, workspace, api_token_cipher FROM railway_accounts WHERE id = $1",
        )
        .bind(acct_id)
        .fetch_optional(&state.pool)
        .await
        .ok()
        .flatten()
    } else {
        None
    };

    match inspect_slot_railway(&state.pool, &state.config, &slot, account.as_ref()).await {
        Ok(data) => (StatusCode::OK, Json(data)).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response(),
    }
}

pub async fn redeploy_slot(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let slot = match sqlx::query_as::<_, SlotSecretRow>(
        r#"
        SELECT id, railway_account_id, project_name, project_id, service_name,
               server_addr, server_port, frp_token_cipher, remote_port
        FROM slots
        WHERE id = $1
        "#,
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await
    {
        Ok(Some(s)) => s,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "detail": "slot not found" })),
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

    let account = if let Some(ref acct_id) = slot.railway_account_id {
        sqlx::query_as::<_, RailwayAccountSecret>(
            "SELECT id, label, workspace, api_token_cipher FROM railway_accounts WHERE id = $1",
        )
        .bind(acct_id)
        .fetch_optional(&state.pool)
        .await
        .ok()
        .flatten()
    } else {
        None
    };

    match redeploy_slot_railway(&state.pool, &state.config, &slot, account.as_ref()).await {
        Ok(()) => (StatusCode::OK, Json(json!({ "ok": true }))).into_response(),
        Err(err) => (StatusCode::BAD_GATEWAY, Json(json!({ "detail": err }))).into_response(),
    }
}

pub async fn force_free_slot(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let row = sqlx::query_scalar::<_, String>(
        r#"
        UPDATE slots
        SET current_session_id = NULL,
            status = CASE
                WHEN server_addr IS NOT NULL AND server_port IS NOT NULL THEN 'free'
                ELSE 'tcp_pending'
            END,
            updated_at = NOW()
        WHERE id = $1
        RETURNING project_name
        "#,
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await;

    match row {
        Ok(Some(name)) => {
            let _ = sqlx::query(
                "UPDATE sessions SET status = 'closed', ended_at = NOW() WHERE slot_id = $1 AND status = 'active'",
            )
            .bind(&id)
            .execute(&state.pool)
            .await;
            let _ = record_audit(&state.pool, "admin", "slot_force_free", Some(&name)).await;
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "slot not found" })),
        )
            .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": e.to_string() })),
        )
            .into_response(),
    }
}

pub async fn delete_slot(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let res = sqlx::query("DELETE FROM slots WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await;

    match res {
        Ok(r) if r.rows_affected() > 0 => {
            let _ = record_audit(&state.pool, "admin", "slot_deleted", Some(&id)).await;
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }
        Ok(_) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "slot not found" })),
        )
            .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": e.to_string() })),
        )
            .into_response(),
    }
}

