pub mod fb_downloader;
pub mod registry;

use axum::Router;

use crate::core::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .merge(registry::router())
        .merge(fb_downloader::routes::router())
}
