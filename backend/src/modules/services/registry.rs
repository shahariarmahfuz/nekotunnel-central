use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{delete, get},
    Json, Router,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::FromRow;
use uuid::Uuid;

use crate::core::{
    audit::record_audit,
    auth::require_admin,
    security::{decrypt_secret, encrypt_secret},
    state::AppState,
};

#[derive(Debug, Clone, FromRow)]
pub struct ServiceRow {
    pub slug: String,
    pub name: String,
    pub description: String,
    pub category: String,
    pub public_path: String,
    pub admin_path: String,
    pub enabled: bool,
    pub maintenance_message: Option<String>,
    pub rate_limit_per_min: i32,
    pub api_host: Option<String>,
    pub api_key_cipher: Option<String>,
    pub total_requests: i64,
    pub success_requests: i64,
    pub failed_requests: i64,
    pub last_request_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PublicServiceDto {
    pub slug: String,
    pub name: String,
    pub description: String,
    pub category: String,
    pub public_path: String,
    pub enabled: bool,
    pub maintenance_message: Option<String>,
    pub configured: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdminServiceDto {
    pub slug: String,
    pub name: String,
    pub description: String,
    pub category: String,
    pub public_path: String,
    pub admin_path: String,
    pub enabled: bool,
    pub maintenance_message: Option<String>,
    pub rate_limit_per_min: i32,
    pub api_host: Option<String>,
    pub has_db_api_key: bool,
    pub has_env_api_key: bool,
    pub api_key_configured: bool,
    pub api_key_source: String,
    pub total_requests: i64,
    pub success_requests: i64,
    pub failed_requests: i64,
    pub last_request_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, FromRow)]
pub struct ServiceRequestLogDto {
    pub id: String,
    pub service_slug: String,
    pub status: String,
    pub target_summary: Option<String>,
    pub client_ip_hash: Option<String>,
    pub http_status: Option<i32>,
    pub latency_ms: Option<i32>,
    pub error_message: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateServiceReq {
    pub name: Option<String>,
    pub description: Option<String>,
    pub enabled: Option<bool>,
    pub maintenance_message: Option<String>,
    pub rate_limit_per_min: Option<i32>,
    pub api_host: Option<String>,
    pub api_key: Option<String>,
    pub clear_api_key: Option<bool>,
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/services", get(list_public_services))
        .route("/api/services/{slug}", get(get_public_service))
        .route("/api/admin/services", get(list_admin_services))
        .route(
            "/api/admin/services/{slug}",
            get(get_admin_service).patch(update_admin_service),
        )
        .route(
            "/api/admin/services/{slug}/logs",
            get(list_service_logs),
        )
        .route(
            "/api/admin/services/{slug}/logs/clear",
            delete(clear_service_logs),
        )
}

fn env_api_key_for_slug(state: &AppState, slug: &str) -> Option<String> {
    match slug {
        "fb-downloader" | "ig-downloader" => state.config.rapidapi_key.clone(),
        _ => None,
    }
}

fn default_api_host_for_slug(state: &AppState, slug: &str) -> Option<String> {
    match slug {
        "fb-downloader" => Some(state.config.rapidapi_fb_host.clone()),
        "ig-downloader" => Some(state.config.rapidapi_ig_host.clone()),
        _ => None,
    }
}

pub fn requires_api_key(slug: &str) -> bool {
    matches!(slug, "fb-downloader" | "ig-downloader")
}

pub fn to_admin_dto(state: &AppState, row: ServiceRow) -> AdminServiceDto {
    let has_db_api_key = row
        .api_key_cipher
        .as_deref()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let has_env_api_key = env_api_key_for_slug(state, &row.slug).is_some();
    let api_key_configured = !requires_api_key(&row.slug) || has_db_api_key || has_env_api_key;
    let api_key_source = if has_db_api_key {
        "admin".to_string()
    } else if has_env_api_key {
        "env".to_string()
    } else {
        "none".to_string()
    };
    let effective_host = row
        .api_host
        .filter(|h| !h.trim().is_empty())
        .or_else(|| default_api_host_for_slug(state, &row.slug));

    AdminServiceDto {
        slug: row.slug,
        name: row.name,
        description: row.description,
        category: row.category,
        public_path: row.public_path,
        admin_path: row.admin_path,
        enabled: row.enabled,
        maintenance_message: row.maintenance_message,
        rate_limit_per_min: row.rate_limit_per_min,
        api_host: effective_host,
        has_db_api_key,
        has_env_api_key,
        api_key_configured,
        api_key_source,
        total_requests: row.total_requests,
        success_requests: row.success_requests,
        failed_requests: row.failed_requests,
        last_request_at: row.last_request_at,
        created_at: row.created_at,
        updated_at: row.updated_at,
    }
}

pub fn to_public_dto(state: &AppState, row: ServiceRow) -> PublicServiceDto {
    let has_db = row
        .api_key_cipher
        .as_deref()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    let has_env = env_api_key_for_slug(state, &row.slug).is_some();
    let configured = !requires_api_key(&row.slug) || has_db || has_env;

    PublicServiceDto {
        slug: row.slug,
        name: row.name,
        description: row.description,
        category: row.category,
        public_path: row.public_path,
        enabled: row.enabled,
        maintenance_message: row.maintenance_message,
        configured,
    }
}

pub async fn fetch_service_row(
    state: &AppState,
    slug: &str,
) -> Result<Option<ServiceRow>, sqlx::Error> {
    sqlx::query_as::<_, ServiceRow>(
        r#"
        SELECT slug, name, description, category, public_path, admin_path,
               enabled, maintenance_message, rate_limit_per_min, api_host,
               api_key_cipher, total_requests, success_requests, failed_requests,
               last_request_at, created_at, updated_at
        FROM platform_services
        WHERE slug = $1
        "#,
    )
    .bind(slug)
    .fetch_optional(&state.pool)
    .await
}

pub async fn list_services_for_admin(state: &AppState) -> Result<Vec<AdminServiceDto>, sqlx::Error> {
    let rows = sqlx::query_as::<_, ServiceRow>(
        r#"
        SELECT slug, name, description, category, public_path, admin_path,
               enabled, maintenance_message, rate_limit_per_min, api_host,
               api_key_cipher, total_requests, success_requests, failed_requests,
               last_request_at, created_at, updated_at
        FROM platform_services
        ORDER BY CASE WHEN slug = 'tunnel' THEN 0 ELSE 1 END, name ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    Ok(rows.into_iter().map(|r| to_admin_dto(state, r)).collect())
}

pub fn resolve_service_api_credentials(
    state: &AppState,
    row: &ServiceRow,
) -> Result<(String, String), String> {
    let host = row
        .api_host
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| default_api_host_for_slug(state, &row.slug))
        .ok_or_else(|| "Service API host is not configured.".to_string())?;

    let key = if let Some(cipher) = row.api_key_cipher.as_deref().filter(|s| !s.trim().is_empty()) {
        decrypt_secret(&state.config.encryption_key, cipher)?
    } else if let Some(env_key) = env_api_key_for_slug(state, &row.slug) {
        env_key
    } else {
        return Err("RapidAPI key is not configured. Add it in Admin → Services.".to_string());
    };

    Ok((host, key))
}

#[allow(clippy::too_many_arguments)]
pub async fn record_service_request(
    state: &AppState,
    service_slug: &str,
    status: &str,
    target_summary: Option<&str>,
    client_ip_hash: Option<&str>,
    http_status: Option<i32>,
    latency_ms: Option<i32>,
    error_message: Option<&str>,
) {
    let is_success = status == "success";
    let is_failed = status == "error";

    let _ = sqlx::query(
        r#"
        UPDATE platform_services
        SET total_requests = total_requests + 1,
            success_requests = success_requests + $2,
            failed_requests = failed_requests + $3,
            last_request_at = NOW(),
            updated_at = NOW()
        WHERE slug = $1
        "#,
    )
    .bind(service_slug)
    .bind(if is_success { 1_i64 } else { 0_i64 })
    .bind(if is_failed { 1_i64 } else { 0_i64 })
    .execute(&state.pool)
    .await;

    let truncated_target = target_summary.map(|s| s.chars().take(250).collect::<String>());
    let truncated_err = error_message.map(|s| s.chars().take(500).collect::<String>());

    let _ = sqlx::query(
        r#"
        INSERT INTO service_request_logs
            (id, service_slug, status, target_summary, client_ip_hash, http_status, latency_ms, error_message)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        "#,
    )
    .bind(Uuid::new_v4().to_string())
    .bind(service_slug)
    .bind(status)
    .bind(truncated_target)
    .bind(client_ip_hash)
    .bind(http_status)
    .bind(latency_ms)
    .bind(truncated_err)
    .execute(&state.pool)
    .await;
}

async fn list_public_services(State(state): State<AppState>) -> impl IntoResponse {
    let rows = sqlx::query_as::<_, ServiceRow>(
        r#"
        SELECT slug, name, description, category, public_path, admin_path,
               enabled, maintenance_message, rate_limit_per_min, api_host,
               api_key_cipher, total_requests, success_requests, failed_requests,
               last_request_at, created_at, updated_at
        FROM platform_services
        ORDER BY CASE WHEN slug = 'fb-downloader' THEN 0 WHEN slug = 'ig-downloader' THEN 1 WHEN slug = 'live-board' THEN 2 WHEN slug = 'tunnel' THEN 3 ELSE 4 END, name ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await;

    match rows {
        Ok(items) => {
            let services: Vec<PublicServiceDto> =
                items.into_iter().map(|r| to_public_dto(&state, r)).collect();
            (StatusCode::OK, Json(json!({ "services": services }))).into_response()
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": err.to_string() })),
        )
            .into_response(),
    }
}

async fn get_public_service(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> impl IntoResponse {
    match fetch_service_row(&state, &slug).await {
        Ok(Some(row)) => (StatusCode::OK, Json(json!(to_public_dto(&state, row)))).into_response(),
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "Service not found" })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": err.to_string() })),
        )
            .into_response(),
    }
}

async fn list_admin_services(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    match list_services_for_admin(&state).await {
        Ok(services) => (StatusCode::OK, Json(json!({ "services": services }))).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": err.to_string() })),
        )
            .into_response(),
    }
}

async fn get_admin_service(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let row = match fetch_service_row(&state, &slug).await {
        Ok(Some(r)) => r,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "detail": "Service not found" })),
            )
                .into_response();
        }
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "detail": err.to_string() })),
            )
                .into_response();
        }
    };

    let logs = sqlx::query_as::<_, ServiceRequestLogDto>(
        r#"
        SELECT id, service_slug, status, target_summary, client_ip_hash,
               http_status, latency_ms, error_message, created_at
        FROM service_request_logs
        WHERE service_slug = $1
        ORDER BY created_at DESC
        LIMIT 50
        "#,
    )
    .bind(&slug)
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    (
        StatusCode::OK,
        Json(json!({
            "service": to_admin_dto(&state, row),
            "logs": logs,
        })),
    )
        .into_response()
}

async fn update_admin_service(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
    Json(req): Json<UpdateServiceReq>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let current = match fetch_service_row(&state, &slug).await {
        Ok(Some(r)) => r,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "detail": "Service not found" })),
            )
                .into_response();
        }
        Err(err) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "detail": err.to_string() })),
            )
                .into_response();
        }
    };

    let name = req
        .name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(current.name);
    let description = req
        .description
        .map(|s| s.trim().to_string())
        .unwrap_or(current.description);
    let enabled = req.enabled.unwrap_or(current.enabled);
    let maintenance_message = match req.maintenance_message {
        Some(m) => {
            let trimmed = m.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        }
        None => current.maintenance_message,
    };
    let rate_limit_per_min = req
        .rate_limit_per_min
        .map(|n| n.clamp(1, 600))
        .unwrap_or(current.rate_limit_per_min);
    let api_host = match req.api_host {
        Some(h) => {
            let trimmed = h.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            }
        }
        None => current.api_host,
    };

    let mut key_changed = false;
    let api_key_cipher = if req.clear_api_key.unwrap_or(false) {
        key_changed = true;
        None
    } else if let Some(raw_key) = req.api_key.map(|k| k.trim().to_string()).filter(|k| !k.is_empty()) {
        match encrypt_secret(&state.config.encryption_key, &raw_key) {
            Ok(cipher) => {
                key_changed = true;
                Some(cipher)
            }
            Err(err) => {
                return (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    Json(json!({ "detail": err })),
                )
                    .into_response();
            }
        }
    } else {
        current.api_key_cipher
    };

    let updated = sqlx::query_as::<_, ServiceRow>(
        r#"
        UPDATE platform_services
        SET name = $2,
            description = $3,
            enabled = $4,
            maintenance_message = $5,
            rate_limit_per_min = $6,
            api_host = $7,
            api_key_cipher = $8,
            updated_at = NOW()
        WHERE slug = $1
        RETURNING slug, name, description, category, public_path, admin_path,
                  enabled, maintenance_message, rate_limit_per_min, api_host,
                  api_key_cipher, total_requests, success_requests, failed_requests,
                  last_request_at, created_at, updated_at
        "#,
    )
    .bind(&slug)
    .bind(&name)
    .bind(&description)
    .bind(enabled)
    .bind(&maintenance_message)
    .bind(rate_limit_per_min)
    .bind(&api_host)
    .bind(&api_key_cipher)
    .fetch_one(&state.pool)
    .await;

    match updated {
        Ok(row) => {
            let details = format!(
                "service={slug} enabled={enabled} rate_limit={rate_limit_per_min}/min key_updated={key_changed}"
            );
            let _ = record_audit(&state.pool, "admin", "service.updated", Some(&details)).await;
            (
                StatusCode::OK,
                Json(json!({ "service": to_admin_dto(&state, row) })),
            )
                .into_response()
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": err.to_string() })),
        )
            .into_response(),
    }
}

async fn list_service_logs(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let logs = sqlx::query_as::<_, ServiceRequestLogDto>(
        r#"
        SELECT id, service_slug, status, target_summary, client_ip_hash,
               http_status, latency_ms, error_message, created_at
        FROM service_request_logs
        WHERE service_slug = $1
        ORDER BY created_at DESC
        LIMIT 100
        "#,
    )
    .bind(&slug)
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

async fn clear_service_logs(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(slug): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = require_admin(&headers, &state).await {
        return err.into_response();
    }

    let res = sqlx::query("DELETE FROM service_request_logs WHERE service_slug = $1")
        .bind(&slug)
        .execute(&state.pool)
        .await;

    match res {
        Ok(done) => {
            let details = format!("service={slug} deleted={}", done.rows_affected());
            let _ =
                record_audit(&state.pool, "admin", "service.logs_cleared", Some(&details)).await;
            (
                StatusCode::OK,
                Json(json!({ "ok": true, "deleted": done.rows_affected() })),
            )
                .into_response()
        }
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": err.to_string() })),
        )
            .into_response(),
    }
}
