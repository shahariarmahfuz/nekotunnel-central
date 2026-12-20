mod core;
mod modules;

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::RwLock;
use tower_http::trace::TraceLayer;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::{
    core::{
        config::Config,
        db::{create_pool, init_schema},
        rate_limit::RateLimiter,
        state::AppState,
    },
    modules::tunnel::sessions::cleanup_stale_sessions,
};

#[tokio::main]
async fn main() {
    let _ = dotenvy::dotenv();

    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "nekotunnel_backend=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let config = Config::from_env().unwrap_or_else(|err| {
        tracing::error!("Configuration error: {err}");
        std::process::exit(1);
    });

    let pool = create_pool(&config.database_url)
        .await
        .unwrap_or_else(|err| {
            tracing::error!("Database connection error: {err}");
            std::process::exit(1);
        });

    init_schema(&pool).await.unwrap_or_else(|err| {
        tracing::error!("Schema initialization error: {err}");
        std::process::exit(1);
    });

    tracing::info!("PostgreSQL schema initialized");

    match crate::core::auth::bootstrap_admin_token_if_missing(
        &pool,
        config.admin_token.as_deref(),
    )
    .await
    {
        Ok(true) => tracing::info!("Seeded initial admin token hash into PostgreSQL app_settings"),
        Ok(false) => {}
        Err(err) => {
            tracing::error!("{err}");
            std::process::exit(1);
        }
    }

    let cleanup_pool = pool.clone();
    let cleanup_interval = config.cleanup_interval_seconds;
    let session_ttl = config.session_ttl_seconds;
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(cleanup_interval));
        loop {
            ticker.tick().await;
            match cleanup_stale_sessions(&cleanup_pool, session_ttl).await {
                Ok(n) if n > 0 => tracing::info!("Cleaned up {n} stale session(s)"),
                Ok(_) => {}
                Err(err) => tracing::warn!("Stale session cleanup error: {err}"),
            }
        }
    });

    let http = reqwest::Client::builder()
        .user_agent("NekoTunnel-Central/0.3")
        .connect_timeout(Duration::from_secs(10))
        .build()
        .unwrap_or_else(|err| {
            tracing::error!("Failed to initialize HTTP client: {err}");
            std::process::exit(1);
        });

    let bind_addr = config.backend_addr.clone();
    let state = AppState {
        pool,
        config,
        login_jobs: Arc::new(RwLock::new(HashMap::new())),
        http,
        rate_limiter: RateLimiter::new(),
        live_board_hub: crate::modules::services::live_board::hub::LiveBoardHub::new(),
    };
    let app = modules::build_router(state).layer(TraceLayer::new_for_http());

    let listener = TcpListener::bind(&bind_addr).await.unwrap_or_else(|err| {
        tracing::error!("Failed to bind {bind_addr}: {err}");
        std::process::exit(1);
    });

    tracing::info!("NekoTunnel Central backend listening internally on http://{bind_addr}");

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .unwrap_or_else(|err| {
            tracing::error!("Server error: {err}");
            std::process::exit(1);
        });
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    tracing::info!("Shutdown signal received");
}
