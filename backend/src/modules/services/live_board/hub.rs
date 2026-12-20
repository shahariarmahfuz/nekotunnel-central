use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::{FromRow, PgPool};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{broadcast, RwLock};

pub const MAX_BOARD_CONTENT_BYTES: usize = 200 * 1024;
const BROADCAST_CAPACITY: usize = 256;

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum BoardEvent {
    Init {
        room: String,
        content: String,
        revision: i64,
        last_author: Option<String>,
        updated_at: DateTime<Utc>,
        online: usize,
    },
    Update {
        room: String,
        content: String,
        revision: i64,
        client_id: String,
        author: Option<String>,
        updated_at: DateTime<Utc>,
        online: usize,
    },
    Presence {
        room: String,
        online: usize,
    },
    NotesChanged {
        room: String,
    },
}

#[derive(Clone, Debug, FromRow)]
struct LiveBoardRow {
    content: String,
    revision: i64,
    last_author: Option<String>,
    updated_at: DateTime<Utc>,
}

struct RoomRuntime {
    tx: broadcast::Sender<BoardEvent>,
    active_clients: usize,
    content: String,
    revision: i64,
    last_author: Option<String>,
    updated_at: DateTime<Utc>,
}

#[derive(Clone, Default)]
pub struct LiveBoardHub {
    rooms: Arc<RwLock<HashMap<String, RoomRuntime>>>,
}

pub struct PresenceGuard {
    hub: LiveBoardHub,
    room: String,
}

impl Drop for PresenceGuard {
    fn drop(&mut self) {
        let hub = self.hub.clone();
        let room = self.room.clone();
        if let Ok(handle) = tokio::runtime::Handle::try_current() {
            handle.spawn(async move {
                hub.leave_room(&room).await;
            });
        }
    }
}

pub fn sanitize_room(raw: Option<&str>) -> String {
    let input = raw.unwrap_or("main").trim().to_ascii_lowercase();
    if input.is_empty() {
        return "main".to_string();
    }
    let cleaned: String = input
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        .take(32)
        .collect();
    if cleaned.is_empty() {
        "main".to_string()
    } else {
        cleaned
    }
}

pub fn sanitize_author(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() {
        return None;
    }
    let cleaned: String = trimmed
        .chars()
        .filter(|c| !c.is_control())
        .take(40)
        .collect();
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

impl LiveBoardHub {
    pub fn new() -> Self {
        Self::default()
    }

    async fn ensure_room(&self, pool: &PgPool, room: &str) {
        {
            let rooms = self.rooms.read().await;
            if rooms.contains_key(room) {
                return;
            }
        }

        // Load latest persisted content from PostgreSQL if available
        let db_row = sqlx::query_as::<_, LiveBoardRow>(
            r#"
            SELECT content, revision, last_author, updated_at
            FROM live_boards
            WHERE room = $1
            "#,
        )
        .bind(room)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten();

        let mut rooms = self.rooms.write().await;
        if rooms.contains_key(room) {
            return;
        }

        let (tx, _) = broadcast::channel(BROADCAST_CAPACITY);
        let (content, revision, last_author, updated_at) = match db_row {
            Some(row) => (row.content, row.revision, row.last_author, row.updated_at),
            None => (String::new(), 0, None, Utc::now()),
        };

        rooms.insert(
            room.to_string(),
            RoomRuntime {
                tx,
                active_clients: 0,
                content,
                revision,
                last_author,
                updated_at,
            },
        );
    }

    pub async fn subscribe(
        &self,
        pool: &PgPool,
        room: &str,
    ) -> (BoardEvent, broadcast::Receiver<BoardEvent>, PresenceGuard) {
        self.ensure_room(pool, room).await;

        let mut rooms = self.rooms.write().await;
        let runtime = rooms.get_mut(room).expect("room must exist");
        runtime.active_clients += 1;
        let online = runtime.active_clients;
        let rx = runtime.tx.subscribe();
        let init_event = BoardEvent::Init {
            room: room.to_string(),
            content: runtime.content.clone(),
            revision: runtime.revision,
            last_author: runtime.last_author.clone(),
            updated_at: runtime.updated_at,
            online,
        };
        let _ = runtime.tx.send(BoardEvent::Presence {
            room: room.to_string(),
            online,
        });

        let guard = PresenceGuard {
            hub: self.clone(),
            room: room.to_string(),
        };
        (init_event, rx, guard)
    }

    async fn leave_room(&self, room: &str) {
        let mut rooms = self.rooms.write().await;
        if let Some(runtime) = rooms.get_mut(room) {
            runtime.active_clients = runtime.active_clients.saturating_sub(1);
            let online = runtime.active_clients;
            let _ = runtime.tx.send(BoardEvent::Presence {
                room: room.to_string(),
                online,
            });
        }
    }

    pub async fn snapshot(&self, pool: &PgPool, room: &str) -> BoardEvent {
        self.ensure_room(pool, room).await;
        let rooms = self.rooms.read().await;
        let runtime = rooms.get(room).expect("room must exist");
        BoardEvent::Init {
            room: room.to_string(),
            content: runtime.content.clone(),
            revision: runtime.revision,
            last_author: runtime.last_author.clone(),
            updated_at: runtime.updated_at,
            online: runtime.active_clients,
        }
    }

    pub async fn apply_update(
        &self,
        pool: &PgPool,
        room: &str,
        content: String,
        client_id: String,
        author: Option<String>,
    ) -> (i64, DateTime<Utc>, usize) {
        self.ensure_room(pool, room).await;

        let now = Utc::now();
        let (revision, online) = {
            let mut rooms = self.rooms.write().await;
            let runtime = rooms.get_mut(room).expect("room must exist");
            runtime.revision += 1;
            runtime.content = content.clone();
            runtime.last_author = author.clone();
            runtime.updated_at = now;

            let event = BoardEvent::Update {
                room: room.to_string(),
                content: content.clone(),
                revision: runtime.revision,
                client_id,
                author: author.clone(),
                updated_at: now,
                online: runtime.active_clients,
            };
            let _ = runtime.tx.send(event);
            (runtime.revision, runtime.active_clients)
        };

        // Persist latest board state to PostgreSQL so restarts preserve live content
        let _ = sqlx::query(
            r#"
            INSERT INTO live_boards (room, content, revision, last_author, updated_at)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (room) DO UPDATE
            SET content = EXCLUDED.content,
                revision = EXCLUDED.revision,
                last_author = EXCLUDED.last_author,
                updated_at = EXCLUDED.updated_at
            "#,
        )
        .bind(room)
        .bind(&content)
        .bind(revision)
        .bind(&author)
        .bind(now)
        .execute(pool)
        .await;

        (revision, now, online)
    }

    pub async fn notify_notes_changed(&self, room: &str) {
        let rooms = self.rooms.read().await;
        if let Some(runtime) = rooms.get(room) {
            let _ = runtime.tx.send(BoardEvent::NotesChanged {
                room: room.to_string(),
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_room_and_author() {
        assert_eq!(sanitize_room(None), "main");
        assert_eq!(sanitize_room(Some("")), "main");
        assert_eq!(sanitize_room(Some("Team Room #1!!")), "teamroom1");
        assert_eq!(sanitize_room(Some("my_room-2")), "my_room-2");
        assert_eq!(sanitize_room(Some("///")), "main");
        assert_eq!(sanitize_author(Some("  Alice\n")), Some("Alice".to_string()));
        assert_eq!(sanitize_author(Some("   ")), None);
    }
}
