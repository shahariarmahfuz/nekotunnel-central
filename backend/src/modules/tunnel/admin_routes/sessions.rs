use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use serde_json::json;

use crate::{
    core::{auth::require_admin, state::AppState},
    modules::tunnel::{models::SessionDto, sessions::terminate_session_admin},
};

pub async fn list_sessions(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    match sqlx::query_as::<_, SessionDto>(
        r#"
        SELECT se.id, se.user_id, u.name AS user_name,
               se.slot_id, sl.project_name AS slot_project_name,
               sl.server_addr, sl.server_port,
               se.status, se.client_local_port, se.proxy_name,
               se.started_at, se.last_heartbeat_at, se.ended_at
        FROM sessions se
        JOIN users u ON u.id = se.user_id
        JOIN slots sl ON sl.id = se.slot_id
        ORDER BY se.started_at DESC
        LIMIT 100
        "#,
    )
    .fetch_all(&state.pool)
    .await
    {
        Ok(sessions) => (StatusCode::OK, Json(json!({ "sessions": sessions }))).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": e.to_string() })),
        )
            .into_response(),
    }
}

pub async fn terminate_session(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    match terminate_session_admin(&state.pool, &id).await {
        Ok(true) => (StatusCode::OK, Json(json!({ "ok": true }))).into_response(),
        Ok(false) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "active session not found" })),
        )
            .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": e.to_string() })),
        )
            .into_response(),
    }
}

