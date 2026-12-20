use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::IntoResponse;
use axum::Json;
use serde::Deserialize;
use tokio::sync::{broadcast, RwLock};
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::StreamExt;

use crate::db::{Database, ReportSubmitError, VoteOutcome};
use crate::dynamic::compute_overlays;
use crate::graph::TransitGraph;
use crate::models::{
    ConditionsResponse, CreateReportRequest, EdgeOverlay, EdgeStatus, LatLng, LiveEvent,
    NetworkEdgeView, NetworkResponse, RouteRequest, ScenarioInfo, SetScenarioRequest,
    TrafficScenario, WeatherSnapshot,
};
use crate::routing::compute_routes;

pub struct LiveState {
    pub scenario: TrafficScenario,
    pub overlays: Vec<EdgeOverlay>,
    pub active_reports_count: usize,
}

pub struct AppState {
    pub graph: TransitGraph,
    pub db: Database,
    pub live: RwLock<LiveState>,
    pub weather: RwLock<Option<WeatherSnapshot>>,
    pub events: broadcast::Sender<LiveEvent>,
}

/// Derives an anonymized client key from X-Device-Id (localStorage UUID)
/// or X-Forwarded-For proxy IP without requiring user login or storing PII.
fn extract_client_key(headers: &HeaderMap) -> String {
    if let Some(dev) = headers
        .get("x-device-id")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim())
        .filter(|s| s.len() >= 8 && s.len() <= 64 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'))
    {
        return format!("dev:{dev}");
    }
    if let Some(ip) = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && s.len() <= 48)
    {
        return format!("ip:{ip}");
    }
    "anon:default".to_string()
}

impl AppState {
    pub async fn refresh_overlays(&self, event_type: &str) -> Result<LiveEvent, String> {
        let scenario = self.db.get_scenario()?;
        let reports = self.db.list_active_reports()?;
        let active_reports_count = reports.len();
        let overlays = compute_overlays(&self.graph, scenario, &reports);
        {
            let mut live = self.live.write().await;
            live.scenario = scenario;
            live.overlays = overlays;
            live.active_reports_count = active_reports_count;
        }
        let evt = LiveEvent {
            event_type: event_type.to_string(),
            scenario,
            active_reports_count,
        };
        let _ = self.events.send(evt.clone());
        Ok(evt)
    }
}

pub async fn health(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let live = state.live.read().await;
    Json(serde_json::json!({
        "status": "ok",
        "city": state.graph.city,
        "nodes": state.graph.nodes.len(),
        "edges": state.graph.edges.len(),
        "scenario": live.scenario,
        "activeReports": live.active_reports_count
    }))
}

async fn build_stats_json(state: &Arc<AppState>, visitor_count: i64) -> serde_json::Value {
    let live = state.live.read().await;
    let mut route_ids = std::collections::HashSet::new();
    let mut metro_routes = std::collections::HashSet::new();
    let mut rail_routes = std::collections::HashSet::new();
    let mut bus_routes = std::collections::HashSet::new();
    let mut auto_routes = std::collections::HashSet::new();
    for e in &state.graph.edges {
        if e.data.mode == crate::models::TransportMode::Walk {
            continue;
        }
        route_ids.insert(e.data.route_id.as_str());
        match e.data.mode {
            crate::models::TransportMode::Metro => {
                metro_routes.insert(e.data.route_id.as_str());
            }
            crate::models::TransportMode::Rail => {
                rail_routes.insert(e.data.route_id.as_str());
            }
            crate::models::TransportMode::Bus => {
                bus_routes.insert(e.data.route_id.as_str());
            }
            crate::models::TransportMode::Auto => {
                auto_routes.insert(e.data.route_id.as_str());
            }
            crate::models::TransportMode::Walk => {}
        }
    }
    serde_json::json!({
        "visitorCount": visitor_count,
        "nodesCount": state.graph.nodes.len(),
        "edgesCount": state.graph.edges.len(),
        "routesCount": route_ids.len(),
        "metroRoutesCount": metro_routes.len(),
        "railRoutesCount": rail_routes.len(),
        "busRoutesCount": bus_routes.len(),
        "autoRoutesCount": auto_routes.len(),
        "activeReportsCount": live.active_reports_count,
        "scenario": live.scenario,
        "version": state.graph.version
    })
}

pub async fn get_stats(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let count = state.db.get_visitor_count().unwrap_or(0);
    Json(build_stats_json(&state, count).await)
}

pub async fn record_visit(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let count = state.db.increment_visitor_count().unwrap_or(0);
    Json(build_stats_json(&state, count).await)
}

pub async fn get_network(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let live = state.live.read().await;
    let edges: Vec<NetworkEdgeView> = state
        .graph
        .edges
        .iter()
        .map(|e| {
            let ov = &live.overlays[e.idx];
            let from_n = &state.graph.nodes[e.from];
            let to_n = &state.graph.nodes[e.to];
            let polyline = e.data.polyline.clone().unwrap_or_else(|| {
                vec![
                    LatLng {
                        lat: from_n.lat,
                        lng: from_n.lng,
                    },
                    LatLng {
                        lat: to_n.lat,
                        lng: to_n.lng,
                    },
                ]
            });
            NetworkEdgeView {
                id: e.data.id.clone(),
                from: e.data.from.clone(),
                to: e.data.to.clone(),
                mode: e.data.mode,
                route_id: e.data.route_id.clone(),
                route_name: e.data.route_name.clone(),
                line_color: e.data.line_color.clone(),
                corridor: e.data.corridor.clone(),
                status: ov.status,
                time_multiplier: (ov.time_multiplier * 100.0).round() / 100.0,
                base_time_min: e.data.base_time_min,
                live_time_min: ((e.data.base_time_min * ov.time_multiplier) * 10.0).round() / 10.0,
                distance_km: e.data.distance_km,
                fare_inr: e.data.fare_inr,
                ac: e.data.ac,
                report_count: ov.report_count,
                polyline,
            }
        })
        .collect();

    Json(NetworkResponse {
        city: state.graph.city.clone(),
        version: state.graph.version.clone(),
        bounds: state.graph.bounds.clone(),
        scenario: live.scenario,
        nodes: state.graph.nodes.clone(),
        edges,
    })
}

#[derive(Deserialize)]
pub struct SearchQuery {
    #[serde(default)]
    pub q: String,
    #[serde(default = "default_limit")]
    pub limit: usize,
}
fn default_limit() -> usize {
    12
}

pub async fn search_nodes(
    State(state): State<Arc<AppState>>,
    Query(query): Query<SearchQuery>,
) -> impl IntoResponse {
    let matches = state.graph.search_nodes(&query.q, query.limit.min(30));
    Json(matches)
}

pub async fn post_route(
    State(state): State<Arc<AppState>>,
    Json(req): Json<RouteRequest>,
) -> impl IntoResponse {
    let live = state.live.read().await;
    let res = compute_routes(
        &state.graph,
        &live.overlays,
        live.scenario,
        live.active_reports_count,
        &req,
    );
    Json(res)
}

pub async fn get_conditions(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let live = state.live.read().await;
    let active_reports = state.db.list_active_reports().unwrap_or_default();
    let congested_edges_count = live
        .overlays
        .iter()
        .filter(|o| o.status == EdgeStatus::Congested)
        .count();
    let diverted_edges_count = live
        .overlays
        .iter()
        .filter(|o| o.status == EdgeStatus::Diverted)
        .count();
    let suspended_edges_count = live
        .overlays
        .iter()
        .filter(|o| o.status == EdgeStatus::Suspended)
        .count();

    let scenarios = [
        TrafficScenario::Normal,
        TrafficScenario::OfficePeak,
        TrafficScenario::HeavyMonsoon,
        TrafficScenario::NightSparse,
    ]
    .into_iter()
    .map(|s| ScenarioInfo {
        id: s,
        label: s.label().to_string(),
        description: s.description().to_string(),
    })
    .collect();

    let weather = state.weather.read().await.clone();

    Json(ConditionsResponse {
        scenario: live.scenario,
        scenario_label: live.scenario.label().to_string(),
        scenario_description: live.scenario.description().to_string(),
        scenarios,
        active_reports,
        congested_edges_count,
        suspended_edges_count,
        diverted_edges_count,
        weather,
    })
}

pub async fn set_scenario(
    State(state): State<Arc<AppState>>,
    Json(req): Json<SetScenarioRequest>,
) -> impl IntoResponse {
    if let Err(err) = state.db.set_scenario(req.scenario) {
        return (StatusCode::INTERNAL_SERVER_ERROR, err).into_response();
    }
    if let Err(err) = state.refresh_overlays("scenario_updated").await {
        return (StatusCode::INTERNAL_SERVER_ERROR, err).into_response();
    }
    get_conditions(State(state)).await.into_response()
}

pub async fn list_reports(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    match state.db.list_active_reports() {
        Ok(reports) => Json(reports).into_response(),
        Err(err) => (StatusCode::INTERNAL_SERVER_ERROR, err).into_response(),
    }
}

pub async fn create_report(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<CreateReportRequest>,
) -> impl IntoResponse {
    let client_key = extract_client_key(&headers);
    let is_raining_now = state
        .weather
        .read()
        .await
        .as_ref()
        .map(|w| w.is_raining)
        .unwrap_or(false);

    match state.db.create_report(&req, &client_key, is_raining_now) {
        Ok(resp) => {
            let _ = state.refresh_overlays("reports_updated").await;
            let code = if resp.merged {
                StatusCode::OK
            } else {
                StatusCode::CREATED
            };
            (code, Json(resp)).into_response()
        }
        Err(ReportSubmitError::RateLimited(msg)) => {
            (StatusCode::TOO_MANY_REQUESTS, msg).into_response()
        }
        Err(ReportSubmitError::Db(err)) => (StatusCode::INTERNAL_SERVER_ERROR, err).into_response(),
    }
}

pub async fn upvote_report(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let voter_key = extract_client_key(&headers);
    match state.db.upvote_report(&id, &voter_key) {
        Ok(VoteOutcome::Applied) => {
            let _ = state.refresh_overlays("reports_updated").await;
            (StatusCode::OK, Json(serde_json::json!({ "ok": true }))).into_response()
        }
        Ok(VoteOutcome::Duplicate) => (
            StatusCode::CONFLICT,
            "You have already voted on this report.",
        )
            .into_response(),
        Ok(VoteOutcome::NotFound) => {
            (StatusCode::NOT_FOUND, "Report not found or already resolved").into_response()
        }
        Err(err) => (StatusCode::INTERNAL_SERVER_ERROR, err).into_response(),
    }
}

pub async fn resolve_report(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> impl IntoResponse {
    let voter_key = extract_client_key(&headers);
    match state.db.resolve_report(&id, &voter_key) {
        Ok(VoteOutcome::Applied) => {
            let _ = state.refresh_overlays("reports_updated").await;
            (StatusCode::OK, Json(serde_json::json!({ "ok": true }))).into_response()
        }
        Ok(VoteOutcome::Duplicate) => (
            StatusCode::CONFLICT,
            "You have already voted on this report.",
        )
            .into_response(),
        Ok(VoteOutcome::NotFound) => {
            (StatusCode::NOT_FOUND, "Report not found or already resolved").into_response()
        }
        Err(err) => (StatusCode::INTERNAL_SERVER_ERROR, err).into_response(),
    }
}

pub async fn sse_events(
    State(state): State<Arc<AppState>>,
) -> Sse<impl tokio_stream::Stream<Item = Result<Event, Infallible>>> {
    let rx = state.events.subscribe();
    let stream = BroadcastStream::new(rx).filter_map(|msg| match msg {
        Ok(evt) => {
            let data = serde_json::to_string(&evt).unwrap_or_else(|_| "{}".into());
            Some(Ok(Event::default().data(data)))
        }
        Err(_) => None,
    });
    Sse::new(stream).keep_alive(KeepAlive::new().interval(Duration::from_secs(20)).text("ping"))
}
