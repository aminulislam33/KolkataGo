mod contributions;
mod db;
mod dynamic;
mod graph;
mod handlers;
mod models;
mod routing;
mod timetable;
mod walk_router;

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
    let timetable_path = std::env::var("TIMETABLE_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("../data/suburban_timetable.json"));

    let mut graph = TransitGraph::load_from_file(&network_path)
        .expect("Failed to load Kolkata transit network JSON");
    let timetable = Arc::new(timetable::SuburbanTimetable::load_from_file(&timetable_path));
    let walk_router = Arc::new(walk_router::WalkRouter::new());
    let db = Database::open(&db_path).expect("Failed to initialize SQLite database");

    // Re-apply all peer-approved community contributions on startup so they stay live!
    if let Ok(approved) = db.list_contributions(Some("approved")) {
        let count = approved.len();
        for rec in &approved {
            graph.apply_approved_contribution(rec);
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
    let overlays = compute_overlays(&graph, scenario, &initial_reports);
    let active_reports_count = initial_reports.len();

    let (events_tx, _) = broadcast::channel(64);
    let state = Arc::new(AppState {
        graph: RwLock::new(graph),
        timetable,
        walk_router,
        db,
        live: RwLock::new(LiveState {
            scenario,
            overlays,
            active_reports_count,
        }),
        weather: RwLock::new(None),
        events: events_tx,
    });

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
