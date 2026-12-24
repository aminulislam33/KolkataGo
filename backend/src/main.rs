mod auth;
mod backup;
mod contributions;
mod db;
mod dynamic;
mod graph;
mod handlers;
mod models;
mod network_cache;
mod origins;
mod routing;
mod throttle;
mod timetable;
mod walk_router;

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use axum::extract::DefaultBodyLimit;
use axum::http::HeaderName;
use axum::routing::{get, post};
use axum::Router;
use tokio::sync::{broadcast, Mutex, RwLock, Semaphore};
use tower_http::compression::CompressionLayer;
use tracing_subscriber::EnvFilter;

use crate::contributions::PlaceLookup;
use crate::db::Database;
use crate::dynamic::OverlaySet;
use crate::graph::TransitGraph;
use crate::handlers::{AppState, LiveState, ENRICH_CONCURRENCY};
use crate::network_cache::NetworkSnapshot;
use crate::origins::AllowedOrigins;

/// Largest request body. A route with 150 stops, the most allowed, is well below this.
const MAX_BODY_BYTES: usize = 128 * 1024;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| EnvFilter::new("kolkata_transit_backend=info,tower_http=info")),
        )
        .init();

    let network_path = std::env::var("NETWORK_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("../data/kolkata_network.json"));
    let db_path = std::env::var("DATABASE_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("./data/transit.db"));
    let timetable_path = std::env::var("TIMETABLE_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("../data/suburban_timetable.json"));

    let mut graph = TransitGraph::load_from_file(&network_path)
        .expect("Failed to load Kolkata transit network JSON");
    let timetable = Arc::new(timetable::SuburbanTimetable::load_from_file(&timetable_path));
    let walk_router = Arc::new(walk_router::WalkRouter::new());
    let backup = backup::Backup::from_env().expect("Invalid backup configuration");
    if let Some(backup) = &backup {
        backup
            .restore(&db_path)
            .await
            .expect("Refusing to start without the existing database backup");
    } else {
        tracing::warn!("Database backups are off: data is lost if this machine's disk is wiped");
    }
    let db = Database::open(&db_path).expect("Failed to initialize SQLite database");

    // Re-apply all approved community contributions on startup so they stay live!
    if let Ok(approved) = db.list_approved_contributions() {
        let mut count = 0;
        for rec in &approved {
            match graph.apply_approved_contribution(rec) {
                Ok(()) => count += 1,
                Err(err) => tracing::warn!("Skipped approved contribution {}: {err}", rec.id),
            }
        }
        if count > 0 {
            tracing::info!("Applied {count} approved community contributions to live graph");
        }
    }

    tracing::info!(
        "Loaded {} transit network: |V|={} nodes, |E|={} directed edges",
        graph.city,
        graph.nodes.len(),
        graph.edges.len()
    );

    let scenario = db.get_scenario().expect("Failed to read scenario");
    let initial_reports = db.list_active_reports().expect("Failed to load active reports");
    let overlays = OverlaySet::compute(&graph, &initial_reports);
    let active_reports_count = initial_reports.len();
    let network = NetworkSnapshot::build(&graph).expect("Failed to serialize the network");

    // Header set by the trusted proxy in front of us (e.g. cf-connecting-ip). Leave unset when
    // clients connect directly, otherwise they could forge it.
    let client_ip_header = std::env::var("CLIENT_IP_HEADER")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(|s| {
            s.trim()
                .parse::<HeaderName>()
                .expect("CLIENT_IP_HEADER is not a valid header name")
        });
    let admin_token = auth::admin_token_from_env();
    if admin_token.is_none() {
        tracing::warn!("No usable ADMIN_TOKEN: community contributions cannot be approved");
    }

    let (events_tx, _) = broadcast::channel(64);
    let state = Arc::new(AppState {
        graph: RwLock::new(Arc::new(graph)),
        network: RwLock::new(Arc::new(network)),
        enrich_slots: Semaphore::new(ENRICH_CONCURRENCY),
        route_slots: Arc::new(Semaphore::new(
            std::thread::available_parallelism().map_or(1, |n| n.get().min(4)),
        )),
        places: PlaceLookup::new(),
        timetable,
        walk_router,
        db: Arc::new(db),
        live: RwLock::new(LiveState {
            scenario,
            overlays: Arc::new(overlays),
            active_reports_count,
        }),
        weather: RwLock::new(None),
        events: events_tx,
        refresh_lock: Mutex::new(()),
        client_ip_header,
        admin_token,
    });

    let backup = backup.map(Arc::new);
    if let Some(backup) = &backup {
        backup
            .mark_current(&state.db)
            .await
            .expect("Failed to read database state");
        let interval = std::env::var("BACKUP_INTERVAL_SECS")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(30)
            .max(1);
        let (backup, backup_state) = (Arc::clone(backup), Arc::clone(&state));
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(std::time::Duration::from_secs(interval)).await;
                if let Err(err) = backup.save(&backup_state.db).await {
                    tracing::warn!("Database backup failed, will retry: {err}");
                }
            }
        });
    }

    // Drop expired reports from routing even when nobody submits anything new.
    {
        let expiry_state = Arc::clone(&state);
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(std::time::Duration::from_secs(60)).await;
                if let Err(err) = expiry_state.expire_reports().await {
                    tracing::warn!("Could not refresh expired reports: {err}");
                }
            }
        });
    }

    // Background Open-Meteo live weather check for Kolkata (free, no API key).
    // Runs on boot and refreshes every 15 minutes to sanity-check waterlogging reports.
    {
        let weather_state = Arc::clone(&state);
        tokio::spawn(async move {
            let client = match reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(6))
                .build()
            {
                Ok(c) => c,
                Err(_) => return,
            };
            let url = "https://api.open-meteo.com/v1/forecast?latitude=22.5726&longitude=88.3639&current=precipitation,rain,weather_code";
            loop {
                if let Ok(resp) = client.get(url).send().await {
                    if let Ok(json) = resp.json::<serde_json::Value>().await {
                        let cur = &json["current"];
                        let precipitation_mm = cur["precipitation"].as_f64().unwrap_or(0.0);
                        let rain_mm = cur["rain"].as_f64().unwrap_or(0.0);
                        let weather_code = cur["weather_code"].as_i64().unwrap_or(0) as i32;
                        let is_raining = precipitation_mm >= 0.2
                            || rain_mm >= 0.2
                            || matches!(weather_code, 51..=67 | 80..=82 | 95..=99);
                        let summary = if is_raining {
                            format!(
                                "Rain detected ({:.1} mm) — waterlogging reports boosted",
                                precipitation_mm.max(rain_mm)
                            )
                        } else {
                            "Clear / no rain detected in Kolkata".to_string()
                        };
                        let snap = crate::models::WeatherSnapshot {
                            precipitation_mm,
                            rain_mm,
                            weather_code,
                            is_raining,
                            summary,
                            updated_at: chrono::Utc::now().to_rfc3339(),
                        };
                        *weather_state.weather.write().await = Some(snap);
                    }
                }
                tokio::time::sleep(std::time::Duration::from_secs(900)).await;
            }
        });
    }

    let origins = AllowedOrigins::from_env();

    let app = Router::new()
        .route("/api/health", get(handlers::health))
        .route("/api/stats", get(handlers::get_stats))
        .route("/api/stats/visit", post(handlers::record_visit))
        .route("/api/network", get(handlers::get_network))
        .route("/api/network/live", get(handlers::get_network_live))
        .route("/api/nodes/search", get(handlers::search_nodes))
        .route("/api/search/miss", post(handlers::record_search_miss_handler))
        .route("/api/route", post(handlers::post_route))
        .route("/api/rail/stats", get(handlers::get_rail_stats))
        .route("/api/rail/trains", get(handlers::get_rail_trains))
        .route("/api/conditions", get(handlers::get_conditions))
        .route("/api/conditions/scenario", post(handlers::set_scenario))
        .route(
            "/api/reports",
            get(handlers::list_reports).post(handlers::create_report),
        )
        .route("/api/reports/{id}/upvote", post(handlers::upvote_report))
        .route("/api/reports/{id}/resolve", post(handlers::resolve_report))
        .route(
            "/api/contributions/enrich",
            post(handlers::enrich_contribution_handler),
        )
        .route(
            "/api/contributions/export",
            get(handlers::export_contributions_handler),
        )
        .route(
            "/api/contributions",
            get(handlers::list_contributions_handler).post(handlers::create_contribution_handler),
        )
        .route(
            "/api/contributions/{id}/vote",
            post(handlers::vote_contribution_handler),
        )
        .route("/api/admin/session", get(handlers::admin_session))
        .route("/api/admin/search-misses", get(handlers::list_search_misses_handler))
        .route(
            "/api/admin/contributions/{id}/decision",
            post(handlers::decide_contribution_handler),
        )
        .route("/api/events", get(handlers::sse_events))
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .layer(axum::middleware::from_fn_with_state(
            origins.clone(),
            origins::refuse_foreign_writes,
        ))
        .layer(origins.cors())
        .layer(CompressionLayer::new())
        .with_state(Arc::clone(&state));

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(8080);
    let host: [u8; 4] = std::env::var("HOST")
        .ok()
        .and_then(|s| s.parse::<std::net::Ipv4Addr>().ok())
        .map(|ip| ip.octets())
        .unwrap_or([0, 0, 0, 0]);
    let addr = SocketAddr::from((host, port));
    tracing::info!("Kolkata Transit Routing API listening on http://{addr}");

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Failed to bind port");
    let server = axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    );
    // Event streams never end, so stop right away instead of draining connections.
    tokio::select! {
        result = server => result.expect("Server error"),
        () = shutdown_signal() => tracing::info!("Shutting down"),
    }
    if let Some(backup) = backup {
        if let Err(err) = backup.save(&state.db).await {
            tracing::error!("Final database backup failed: {err}");
        }
    }
}

/// Resolves on Ctrl+C, or on the SIGTERM a host sends before stopping the container.
async fn shutdown_signal() {
    let interrupt = tokio::signal::ctrl_c();
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        let mut terminate = signal(SignalKind::terminate()).expect("Failed to listen for SIGTERM");
        tokio::select! {
            _ = interrupt => {}
            _ = terminate.recv() => {}
        }
    }
    #[cfg(not(unix))]
    let _ = interrupt.await;
}
