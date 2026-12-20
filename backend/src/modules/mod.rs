pub mod admin;
pub mod health;
pub mod services;
pub mod tunnel;

use axum::Router;

use crate::core::state::AppState;

pub fn build_router(state: AppState) -> Router {
    Router::new()
        .merge(health::router())
        .merge(tunnel::client_routes::router())
        .merge(admin::routes::router())
        .merge(tunnel::admin_routes::router())
        .merge(services::router())
        .with_state(state)
}
