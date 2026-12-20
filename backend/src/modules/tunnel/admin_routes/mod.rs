pub mod accounts;
pub mod sessions;
pub mod slots;
pub mod users;

use axum::{
    routing::{delete, get, post},
    Router,
};

use crate::core::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/admin/accounts", get(accounts::list_accounts))
        .route("/api/admin/accounts/login", post(accounts::start_account_login))
        .route(
            "/api/admin/accounts/login/{job_id}",
            get(accounts::get_account_login_status),
        )
        .route("/api/admin/accounts/{id}/verify", post(accounts::verify_account))
        .route("/api/admin/accounts/{id}/toggle", post(accounts::toggle_account))
        .route("/api/admin/accounts/{id}", delete(accounts::delete_account))
        .route(
            "/api/admin/users",
            get(users::list_users).post(users::create_user),
        )
        .route("/api/admin/users/{id}/token", get(users::reveal_user_token))
        .route("/api/admin/users/{id}/toggle", post(users::toggle_user))
        .route("/api/admin/users/{id}", delete(users::delete_user))
        .route("/api/admin/slots", get(slots::list_slots))
        .route("/api/admin/slots/manual", post(slots::add_manual_slot))
        .route("/api/admin/slots/create", post(slots::create_railway_slots))
        .route("/api/admin/slots/{id}/refresh", post(slots::refresh_slot))
        .route("/api/admin/slots/{id}/redeploy", post(slots::redeploy_slot))
        .route("/api/admin/slots/{id}/inspect", get(slots::inspect_slot))
        .route("/api/admin/slots/{id}/free", post(slots::force_free_slot))
        .route("/api/admin/slots/{id}", delete(slots::delete_slot))
        .route("/api/admin/sessions", get(sessions::list_sessions))
        .route(
            "/api/admin/sessions/{id}/terminate",
            post(sessions::terminate_session),
        )
}
