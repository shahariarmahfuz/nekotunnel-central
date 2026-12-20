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
        security::{decrypt_secret, encrypt_secret, make_user_token, token_hash, token_prefix},
        state::AppState,
    },
    modules::tunnel::models::UserDto,
};

pub async fn list_users(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    match sqlx::query_as::<_, UserDto>(
        r#"
        SELECT u.id, u.name, u.token_prefix,
               (u.token_cipher IS NOT NULL) AS has_token,
               u.status, u.max_sessions, u.created_at,
               COALESCE(COUNT(s.id) FILTER (WHERE s.status = 'active'), 0) AS active_sessions
        FROM users u
        LEFT JOIN sessions s ON s.user_id = u.id
        GROUP BY u.id
        ORDER BY u.created_at DESC
        "#,
    )
    .fetch_all(&state.pool)
    .await
    {
        Ok(users) => (StatusCode::OK, Json(json!({ "users": users }))).into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": e.to_string() })),
        )
            .into_response(),
    }
}

#[derive(Deserialize)]
pub struct CreateUserReq {
    name: String,
    max_sessions: Option<i32>,
}

pub async fn create_user(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateUserReq>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let name = req.name.trim();
    if name.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "detail": "name is required" })),
        )
            .into_response();
    }

    let max_sessions = req.max_sessions.unwrap_or(1).clamp(1, 50);
    let raw_token = make_user_token();
    let prefix = token_prefix(&raw_token);
    let hash = token_hash(&state.config.app_secret, &raw_token);
    let cipher = match encrypt_secret(&state.config.encryption_key, &raw_token) {
        Ok(c) => c,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "detail": e })),
            )
                .into_response()
        }
    };
    let id = Uuid::new_v4().to_string();

    let res = sqlx::query(
        r#"
        INSERT INTO users (id, name, token_prefix, token_hash, token_cipher, status, max_sessions, created_at)
        VALUES ($1, $2, $3, $4, $5, 'active', $6, NOW())
        "#,
    )
    .bind(&id)
    .bind(name)
    .bind(&prefix)
    .bind(&hash)
    .bind(&cipher)
    .bind(max_sessions)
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
        "user_token_created",
        Some(&format!("user={name}")),
    )
    .await;

    (
        StatusCode::CREATED,
        Json(json!({ "id": id, "token": raw_token })),
    )
        .into_response()
}

pub async fn reveal_user_token(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let row = sqlx::query_scalar::<_, Option<String>>(
        "SELECT token_cipher FROM users WHERE id = $1",
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await;

    match row {
        Ok(Some(Some(cipher))) => match decrypt_secret(&state.config.encryption_key, &cipher) {
            Ok(token) => (StatusCode::OK, Json(json!({ "token": token }))).into_response(),
            Err(e) => (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "detail": e })),
            )
                .into_response(),
        },
        Ok(Some(None)) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "Legacy token cannot be revealed. Create a new user token to enable reveal." })),
        )
            .into_response(),
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "user not found" })),
        )
            .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": e.to_string() })),
        )
            .into_response(),
    }
}

pub async fn toggle_user(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let row = sqlx::query_scalar::<_, String>(
        r#"
        UPDATE users
        SET status = CASE WHEN status = 'active' THEN 'disabled' ELSE 'active' END
        WHERE id = $1
        RETURNING name || ':' || status
        "#,
    )
    .bind(&id)
    .fetch_optional(&state.pool)
    .await;

    match row {
        Ok(Some(info)) => {
            let _ = record_audit(&state.pool, "admin", "user_toggled", Some(&info)).await;
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "user not found" })),
        )
            .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": e.to_string() })),
        )
            .into_response(),
    }
}

pub async fn delete_user(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let res = sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(&id)
        .execute(&state.pool)
        .await;

    match res {
        Ok(r) if r.rows_affected() > 0 => {
            let _ = record_audit(&state.pool, "admin", "user_deleted", Some(&id)).await;
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }
        Ok(_) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "user not found" })),
        )
            .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": e.to_string() })),
        )
            .into_response(),
    }
}

