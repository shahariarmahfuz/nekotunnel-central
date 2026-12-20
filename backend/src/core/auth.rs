use axum::{
    http::{header, HeaderMap, StatusCode},
    Json,
};
use serde_json::{json, Value};

use crate::core::{
    security::{verify_admin_session, verify_admin_token},
    state::AppState,
};

pub const SESSION_COOKIE_NAME: &str = "neko_session";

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

pub fn is_admin_authorized(headers: &HeaderMap, state: &AppState) -> bool {
    if let Some(header_token) = headers.get("x-admin-token").and_then(|v| v.to_str().ok()) {
        if verify_admin_token(&state.config.admin_token, Some(header_token)) {
            return true;
        }
    }
    if let Some(cookie_val) = extract_cookie(headers, SESSION_COOKIE_NAME) {
        if verify_admin_session(&state.config.app_secret, &cookie_val) {
            return true;
        }
    }
    false
}

pub fn require_admin(
    headers: &HeaderMap,
    state: &AppState,
) -> Result<(), (StatusCode, Json<Value>)> {
    if is_admin_authorized(headers, state) {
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
