use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse,
    },
    routing::{delete, get, post},
    Json, Router,
};
use chrono::{DateTime, Utc};
use futures_util::stream;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sqlx::FromRow;
use std::convert::Infallible;
use std::time::{Duration, Instant};
use tokio_stream::{wrappers::BroadcastStream, StreamExt as _};
use uuid::Uuid;

use crate::{
    core::{auth::extract_client_ip, security::token_hash, state::AppState},
    modules::services::registry::{fetch_service_row, record_service_request, to_public_dto},
};

use super::hub::{sanitize_author, sanitize_room, MAX_BOARD_CONTENT_BYTES};

pub const SERVICE_SLUG: &str = "live-board";

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/services/live-board/status", get(get_status))
        .route("/api/services/live-board/state", get(get_board_state))
        .route("/api/services/live-board/stream", get(stream_board))
        .route("/api/services/live-board/update", post(update_board))
        .route(
            "/api/services/live-board/notes",
            get(list_notes).post(save_note),
        )
        .route("/api/services/live-board/notes/{id}", delete(delete_note))
}

#[derive(Debug, Deserialize)]
struct RoomQuery {
    room: Option<String>,
}

#[derive(Debug, Deserialize)]
struct UpdateBoardReq {
    room: Option<String>,
    content: String,
    client_id: Option<String>,
    author: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SaveNoteReq {
    room: Option<String>,
    title: Option<String>,
    content: String,
    saved_by: Option<String>,
}

#[derive(Debug, Clone, Serialize, FromRow)]
struct SavedNoteDto {
    id: String,
    room: String,
    title: String,
    content: String,
    saved_by: Option<String>,
    created_at: DateTime<Utc>,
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

async fn check_enabled(state: &AppState) -> Result<i32, (StatusCode, Json<serde_json::Value>)> {
    let service = fetch_service_row(state, SERVICE_SLUG)
        .await
        .map_err(|e| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "detail": e.to_string() })),
            )
        })?
        .ok_or_else(|| {
            (
                StatusCode::NOT_FOUND,
                Json(json!({ "detail": "Service not registered" })),
            )
        })?;

    if !service.enabled {
        let msg = service
            .maintenance_message
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("Live Shared Board is currently disabled for maintenance.");
        return Err((
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "detail": msg })),
        ));
    }

    Ok(service.rate_limit_per_min)
}

async fn get_board_state(
    State(state): State<AppState>,
    Query(query): Query<RoomQuery>,
) -> impl IntoResponse {
    if let Err(err) = check_enabled(&state).await {
        return err.into_response();
    }
    let room = sanitize_room(query.room.as_deref());
    let snapshot = state.live_board_hub.snapshot(&state.pool, &room).await;
    (StatusCode::OK, Json(json!(snapshot))).into_response()
}

async fn stream_board(
    State(state): State<AppState>,
    Query(query): Query<RoomQuery>,
) -> impl IntoResponse {
    if let Err(err) = check_enabled(&state).await {
        return err.into_response();
    }

    let room = sanitize_room(query.room.as_deref());
    let (init_event, rx, guard) = state.live_board_hub.subscribe(&state.pool, &room).await;

    let init_stream = stream::once(async move {
        let payload = serde_json::to_string(&init_event).unwrap_or_else(|_| "{}".to_string());
        Ok::<Event, Infallible>(Event::default().data(payload))
    });

    let live_stream = BroadcastStream::new(rx).filter_map(|msg| match msg {
        Ok(event) => {
            let payload = serde_json::to_string(&event).ok()?;
            Some(Ok::<Event, Infallible>(Event::default().data(payload)))
        }
        Err(_) => None,
    });

    // Keep presence guard alive for the lifetime of the SSE stream
    let combined = init_stream.chain(live_stream).map(move |item| {
        let _keep = &guard;
        item
    });

    Sse::new(combined)
        .keep_alive(
            KeepAlive::new()
                .interval(Duration::from_secs(15))
                .text("ping"),
        )
        .into_response()
}

async fn update_board(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<UpdateBoardReq>,
) -> impl IntoResponse {
    let rate_limit = match check_enabled(&state).await {
        Ok(limit) => limit,
        Err(err) => return err.into_response(),
    };

    let client_ip = extract_client_ip(&headers);
    let ip_hash = token_hash(&state.config.app_secret, &client_ip);
    // Allow fast real-time typing bursts while still respecting admin's configured cap (min 60/min for updates)
    let update_limit = rate_limit.max(60) * 4;
    if let Err(wait_secs) = state
        .rate_limiter
        .check_and_record(&format!("{SERVICE_SLUG}:upd:{ip_hash}"), update_limit)
        .await
    {
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(json!({ "detail": format!("Too many updates. Wait {wait_secs}s.") })),
        )
            .into_response();
    }

    if req.content.len() > MAX_BOARD_CONTENT_BYTES {
        return (
            StatusCode::PAYLOAD_TOO_LARGE,
            Json(json!({ "detail": "Board content exceeds the 200 KB limit." })),
        )
            .into_response();
    }

    let room = sanitize_room(req.room.as_deref());
    let author = sanitize_author(req.author.as_deref());
    let client_id = req
        .client_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(64).collect::<String>())
        .unwrap_or_default();

    let (revision, updated_at, online) = state
        .live_board_hub
        .apply_update(&state.pool, &room, req.content, client_id, author)
        .await;

    (
        StatusCode::OK,
        Json(json!({
            "ok": true,
            "room": room,
            "revision": revision,
            "updated_at": updated_at,
            "online": online,
        })),
    )
        .into_response()
}

async fn list_notes(
    State(state): State<AppState>,
    Query(query): Query<RoomQuery>,
) -> impl IntoResponse {
    if let Err(err) = check_enabled(&state).await {
        return err.into_response();
    }

    let room = sanitize_room(query.room.as_deref());
    let rows = sqlx::query_as::<_, SavedNoteDto>(
        r#"
        SELECT id, room, title, content, saved_by, created_at
        FROM live_board_notes
        WHERE room = $1
        ORDER BY created_at DESC
        LIMIT 50
        "#,
    )
    .bind(&room)
    .fetch_all(&state.pool)
    .await;

    match rows {
        Ok(notes) => (StatusCode::OK, Json(json!({ "notes": notes }))).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": err.to_string() })),
        )
            .into_response(),
    }
}

async fn save_note(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SaveNoteReq>,
) -> impl IntoResponse {
    let started = Instant::now();
    let rate_limit = match check_enabled(&state).await {
        Ok(limit) => limit,
        Err(err) => return err.into_response(),
    };

    let client_ip = extract_client_ip(&headers);
    let ip_hash = token_hash(&state.config.app_secret, &client_ip);
    if let Err(wait_secs) = state
        .rate_limiter
        .check_and_record(&format!("{SERVICE_SLUG}:save:{ip_hash}"), rate_limit)
        .await
    {
        let msg = format!("Rate limit exceeded. Please wait {wait_secs}s.");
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

    let content = req.content;
    if content.trim().is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "detail": "Cannot save an empty board." })),
        )
            .into_response();
    }
    if content.len() > MAX_BOARD_CONTENT_BYTES {
        return (
            StatusCode::PAYLOAD_TOO_LARGE,
            Json(json!({ "detail": "Note content exceeds the 200 KB limit." })),
        )
            .into_response();
    }

    let room = sanitize_room(req.room.as_deref());
    let saved_by = sanitize_author(req.saved_by.as_deref());
    let title = req
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(120).collect::<String>())
        .unwrap_or_else(|| format!("Snapshot {}", Utc::now().format("%b %d, %H:%M")));

    let id = Uuid::new_v4().to_string();
    let inserted = sqlx::query_as::<_, SavedNoteDto>(
        r#"
        INSERT INTO live_board_notes (id, room, title, content, saved_by, created_at)
        VALUES ($1, $2, $3, $4, $5, NOW())
        RETURNING id, room, title, content, saved_by, created_at
        "#,
    )
    .bind(&id)
    .bind(&room)
    .bind(&title)
    .bind(&content)
    .bind(&saved_by)
    .fetch_one(&state.pool)
    .await;

    match inserted {
        Ok(note) => {
            state.live_board_hub.notify_notes_changed(&room).await;
            record_service_request(
                &state,
                SERVICE_SLUG,
                "success",
                Some(&format!("room={room} saved={title}")),
                Some(&ip_hash),
                Some(201),
                Some(started.elapsed().as_millis() as i32),
                None,
            )
            .await;
            (StatusCode::CREATED, Json(json!({ "ok": true, "note": note }))).into_response()
        }
        Err(err) => {
            record_service_request(
                &state,
                SERVICE_SLUG,
                "error",
                Some(&format!("room={room}")),
                Some(&ip_hash),
                Some(500),
                Some(started.elapsed().as_millis() as i32),
                Some(&err.to_string()),
            )
            .await;
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "detail": err.to_string() })),
            )
                .into_response()
        }
    }
}

async fn delete_note(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> impl IntoResponse {
    if let Err(err) = check_enabled(&state).await {
        return err.into_response();
    }

    let deleted = sqlx::query_scalar::<_, String>(
        "DELETE FROM live_board_notes WHERE id = $1 RETURNING room",
    )
    .bind(id.trim())
    .fetch_optional(&state.pool)
    .await;

    match deleted {
        Ok(Some(room)) => {
            state.live_board_hub.notify_notes_changed(&room).await;
            (StatusCode::OK, Json(json!({ "ok": true }))).into_response()
        }
        Ok(None) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "detail": "Note not found" })),
        )
            .into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "detail": err.to_string() })),
        )
            .into_response(),
    }
}
