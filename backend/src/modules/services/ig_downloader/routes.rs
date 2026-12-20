use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::json;
use std::time::Instant;

use crate::{
    core::{auth::extract_client_ip, security::token_hash, state::AppState},
    modules::services::registry::{
        fetch_service_row, record_service_request, resolve_service_api_credentials, to_public_dto,
    },
};

use super::{
    client::fetch_instagram_media,
    validator::{summarize_target_url, validate_instagram_url},
};

pub const SERVICE_SLUG: &str = "ig-downloader";

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/services/ig-downloader/status", get(get_status))
        .route("/api/services/ig-downloader/extract", post(extract_media))
}

#[derive(Debug, Deserialize)]
struct ExtractReq {
    url: String,
}

async fn get_status(State(state): State<AppState>) -> impl IntoResponse {
    match fetch_service_row(&state, SERVICE_SLUG).await {
        Ok(Some(row)) => (StatusCode::OK, Json(json!(to_public_dto(&state, row)))).into_response(),
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "Service not registered" })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": err.to_string() })),
        )
            .into_response(),
    }
}

async fn extract_media(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ExtractReq>,
) -> impl IntoResponse {
    let started = Instant::now();
    let client_ip = extract_client_ip(&headers);
    let ip_hash = token_hash(&state.config.app_secret, &client_ip);

    let service = match fetch_service_row(&state, SERVICE_SLUG).await {
        Ok(Some(s)) => s,
        Ok(None) => {
            return (
                StatusCode::NOT_FOUND,
                Json(json!({ "detail": "Service not registered" })),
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

    if !service.enabled {
        let msg = service
            .maintenance_message
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Instagram Video Downloader is currently disabled for maintenance.");
        record_service_request(
            &state,
            SERVICE_SLUG,
            "disabled",
            None,
            Some(&ip_hash),
            Some(503),
            Some(started.elapsed().as_millis() as i32),
            Some(msg),
        )
        .await;
        return (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "detail": msg }))).into_response();
    }

    let rate_key = format!("{SERVICE_SLUG}:{ip_hash}");
    if let Err(wait_secs) = state
        .rate_limiter
        .check_and_record(&rate_key, service.rate_limit_per_min)
        .await
    {
        let msg = format!("Rate limit exceeded. Please wait {wait_secs}s and try again.");
        record_service_request(
            &state,
            SERVICE_SLUG,
            "rate_limited",
            None,
            Some(&ip_hash),
            Some(429),
            Some(started.elapsed().as_millis() as i32),
            Some(&msg),
        )
        .await;
        return (StatusCode::TOO_MANY_REQUESTS, Json(json!({ "detail": msg }))).into_response();
    }

    let ig_url = match validate_instagram_url(&req.url) {
        Ok(u) => u,
        Err(msg) => {
            return (StatusCode::BAD_REQUEST, Json(json!({ "detail": msg }))).into_response();
        }
    };
    let target_summary = summarize_target_url(&ig_url);

    let (api_host, api_key) = match resolve_service_api_credentials(&state, &service) {
        Ok(creds) => creds,
        Err(msg) => {
            record_service_request(
                &state,
                SERVICE_SLUG,
                "error",
                Some(&target_summary),
                Some(&ip_hash),
                Some(503),
                Some(started.elapsed().as_millis() as i32),
                Some(&msg),
            )
            .await;
            return (StatusCode::SERVICE_UNAVAILABLE, Json(json!({ "detail": msg }))).into_response();
        }
    };

    match fetch_instagram_media(&state.http, &api_host, &api_key, &ig_url).await {
        Ok((result, upstream_status)) => {
            record_service_request(
                &state,
                SERVICE_SLUG,
                "success",
                Some(&target_summary),
                Some(&ip_hash),
                Some(upstream_status as i32),
                Some(started.elapsed().as_millis() as i32),
                None,
            )
            .await;
            (StatusCode::OK, Json(json!({ "ok": true, "media": result }))).into_response()
        }
        Err(err) => {
            record_service_request(
                &state,
                SERVICE_SLUG,
                "error",
                Some(&target_summary),
                Some(&ip_hash),
                Some(err.http_status as i32),
                Some(started.elapsed().as_millis() as i32),
                Some(&err.message),
            )
            .await;
            let status = StatusCode::from_u16(err.http_status).unwrap_or(StatusCode::BAD_GATEWAY);
            (status, Json(json!({ "detail": err.message }))).into_response()
        }
    }
}
