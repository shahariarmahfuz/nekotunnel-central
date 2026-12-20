use axum::{
    http::{header, HeaderMap, StatusCode},
    Json,
};
use serde_json::{json, Value};
use sqlx::PgPool;

use crate::core::{
    security::{hash_admin_token, verify_admin_session, verify_admin_token_hash},
    state::AppState,
};

pub const SESSION_COOKIE_NAME: &str = "neko_session";
pub const ADMIN_TOKEN_SETTING_KEY: &str = "admin_token_hash";

pub async fn get_stored_admin_token_hash(pool: &PgPool) -> Result<Option<String>, sqlx::Error> {
    sqlx::query_scalar::<_, String>("SELECT value FROM app_settings WHERE key = $1")
        .bind(ADMIN_TOKEN_SETTING_KEY)
        .fetch_optional(pool)
        .await
}

async fn hash_admin_token_async(raw: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || hash_admin_token(&raw))
        .await
        .map_err(|e| format!("Argon2id task failed: {e}"))?
}

/// Seeds `admin_token_hash` (Argon2id) in PostgreSQL once if not already present and
/// `ADMIN_TOKEN` bootstrap env var is provided.
pub async fn bootstrap_admin_token_if_missing(
    pool: &PgPool,
    bootstrap_token: Option<&str>,
) -> Result<bool, String> {
    let Some(raw) = bootstrap_token.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(false);
    };
    if get_stored_admin_token_hash(pool)
        .await
        .map_err(|e| format!("Failed to check existing admin token in database: {e}"))?
        .is_some()
    {
        return Ok(false);
    }

    let hashed = hash_admin_token_async(raw.to_string()).await?;
    let result = sqlx::query(
        r#"
        INSERT INTO app_settings (key, value, is_secret, updated_at)
        VALUES ($1, $2, TRUE, NOW())
        ON CONFLICT (key) DO NOTHING
        "#,
    )
    .bind(ADMIN_TOKEN_SETTING_KEY)
    .bind(&hashed)
    .execute(pool)
    .await
    .map_err(|e| format!("Failed to seed admin token in database: {e}"))?;

    Ok(result.rows_affected() > 0)
}

pub async fn verify_admin_token_db(
    pool: &PgPool,
    app_secret: &str,
    provided: Option<&str>,
) -> bool {
    let Some(raw) = provided.map(str::trim).filter(|s| !s.is_empty()) else {
        return false;
    };
    let Ok(Some(stored_hash)) = get_stored_admin_token_hash(pool).await else {
        return false;
    };

    let secret_owned = app_secret.to_string();
    let stored_owned = stored_hash.clone();
    let candidate_owned = raw.to_string();

    let Ok((valid, needs_upgrade)) = tokio::task::spawn_blocking(move || {
        verify_admin_token_hash(&secret_owned, &stored_owned, &candidate_owned)
    })
    .await
    else {
        return false;
    };

    // Transparently upgrade any legacy SHA-256 admin token hash to Argon2id on login
    if valid && needs_upgrade {
        if let Ok(new_hash) = hash_admin_token_async(raw.to_string()).await {
            let _ = sqlx::query(
                r#"
                UPDATE app_settings
                SET value = $2, is_secret = TRUE, updated_at = NOW()
                WHERE key = $1
                "#,
            )
            .bind(ADMIN_TOKEN_SETTING_KEY)
            .bind(&new_hash)
            .execute(pool)
            .await;
        }
    }

    valid
}

/// Atomically sets the initial Argon2id admin token only if none exists yet.
pub async fn set_initial_admin_token_db(
    pool: &PgPool,
    new_token: &str,
) -> Result<bool, String> {
    let hashed = hash_admin_token_async(new_token.trim().to_string()).await?;
    let res = sqlx::query(
        r#"
        INSERT INTO app_settings (key, value, is_secret, updated_at)
        VALUES ($1, $2, TRUE, NOW())
        ON CONFLICT (key) DO NOTHING
        "#,
    )
    .bind(ADMIN_TOKEN_SETTING_KEY)
    .bind(&hashed)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;
    Ok(res.rows_affected() > 0)
}

pub async fn update_admin_token_db(pool: &PgPool, new_token: &str) -> Result<(), String> {
    let hashed = hash_admin_token_async(new_token.trim().to_string()).await?;
    sqlx::query(
        r#"
        INSERT INTO app_settings (key, value, is_secret, updated_at)
        VALUES ($1, $2, TRUE, NOW())
        ON CONFLICT (key) DO UPDATE
        SET value = EXCLUDED.value,
            is_secret = TRUE,
            updated_at = NOW()
        "#,
    )
    .bind(ADMIN_TOKEN_SETTING_KEY)
    .bind(&hashed)
    .execute(pool)
    .await
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn extract_cookie(headers: &HeaderMap, name: &str) -> Option<String> {
    let raw = headers.get(header::COOKIE)?.to_str().ok()?;
    for part in raw.split(';') {
        let trimmed = part.trim();
        if let Some((k, v)) = trimmed.split_once('=') {
            if k.trim() == name {
                return Some(v.trim().to_string());
            }
        }
    }
    None
}

pub async fn is_admin_authorized(headers: &HeaderMap, state: &AppState) -> bool {
    if let Some(cookie_val) = extract_cookie(headers, SESSION_COOKIE_NAME) {
        if verify_admin_session(&state.config.app_secret, &cookie_val) {
            return true;
        }
    }
    if let Some(header_token) = headers.get("x-admin-token").and_then(|v| v.to_str().ok()) {
        if verify_admin_token_db(&state.pool, &state.config.app_secret, Some(header_token)).await {
            return true;
        }
    }
    false
}

pub async fn require_admin(
    headers: &HeaderMap,
    state: &AppState,
) -> Result<(), (StatusCode, Json<Value>)> {
    if is_admin_authorized(headers, state).await {
        Ok(())
    } else {
        Err((
            StatusCode::UNAUTHORIZED,
            Json(json!({ "detail": "admin auth required" })),
        ))
    }
}

pub fn is_https_request(headers: &HeaderMap, state: &AppState) -> bool {
    if let Some(forced) = state.config.cookie_secure {
        return forced;
    }
    headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .map(|proto| proto.split(',').any(|p| p.trim().eq_ignore_ascii_case("https")))
        .unwrap_or(false)
}

pub fn extract_client_ip(headers: &HeaderMap) -> String {
    if let Some(xff) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
        if let Some(first) = xff.split(',').next().map(str::trim).filter(|s| !s.is_empty()) {
            return first.to_string();
        }
    }
    if let Some(real_ip) = headers.get("x-real-ip").and_then(|v| v.to_str().ok()) {
        let trimmed = real_ip.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    "unknown".to_string()
}
