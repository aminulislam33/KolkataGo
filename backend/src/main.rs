mod db;
mod dynamic;
mod graph;
mod handlers;
mod models;
mod routing;

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use axum::routing::{get, post};
use axum::Router;
use tokio::sync::{broadcast, RwLock};
use tower_http::cors::{Any, CorsLayer};
use tracing_subscriber::EnvFilter;

use crate::db::Database;
use crate::dynamic::compute_overlays;
use crate::graph::TransitGraph;
use crate::handlers::{AppState, LiveState};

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

    let graph = TransitGraph::load_from_file(&network_path)
        .expect("Failed to load Kolkata transit network JSON");
    tracing::info!(
        "Loaded {} transit network: |V|={} nodes, |E|={} directed edges",
        graph.city,
        graph.nodes.len(),
        graph.edges.len()
    );

    let db = Database::open(&db_path).expect("Failed to initialize SQLite database");
    let scenario = db.get_scenario().expect("Failed to read scenario");
    let initial_reports = db.list_active_reports().expect("Failed to load active reports");
    let overlays = compute_overlays(&graph, scenario, &initial_reports);
    let active_reports_count = initial_reports.len();

    let (events_tx, _) = broadcast::channel(64);
    let state = Arc::new(AppState {
        graph,
        db,
        live: RwLock::new(LiveState {
            scenario,
            overlays,
            active_reports_count,
        }),
        events: events_tx,
    });

    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    let app = Router::new()
        .route("/api/health", get(handlers::health))
        .route("/api/stats", get(handlers::get_stats))
        .route("/api/stats/visit", post(handlers::record_visit))
        .route("/api/network", get(handlers::get_network))
        .route("/api/nodes/search", get(handlers::search_nodes))
        .route("/api/route", post(handlers::post_route))
        .route("/api/conditions", get(handlers::get_conditions))
        .route("/api/conditions/scenario", post(handlers::set_scenario))
        .route(
            "/api/reports",
            get(handlers::list_reports).post(handlers::create_report),
        )
        .route("/api/reports/{id}/upvote", post(handlers::upvote_report))
        .route("/api/reports/{id}/resolve", post(handlers::resolve_report))
        .route("/api/events", get(handlers::sse_events))
        .layer(cors)
        .with_state(state);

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
    axum::serve(listener, app).await.expect("Server error");
}
