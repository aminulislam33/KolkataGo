use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, HeaderName, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use tokio::sync::{broadcast, Mutex, RwLock, Semaphore};
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::StreamExt;

use crate::auth::{is_admin, ClientKey};
use crate::contributions::{
    confirm_threshold, enrich_contribution, validate_contribution_text, validate_enrich_request,
};
use crate::db::{ContribDecisionOutcome, ContribVoteOutcome, Database, ReportSubmitError, VoteOutcome};
use crate::dynamic::OverlaySet;
use crate::graph::TransitGraph;
use crate::network_cache::NetworkSnapshot;
use crate::models::{
    ConditionsResponse, ContributionRecord, CreateContributionRequest, CreateReportRequest,
    DecideContributionRequest, EdgeStatus, EnrichContributionRequest, LiveEdge, LiveEvent,
    NetworkLiveResponse, RouteRequest, ScenarioInfo, SetScenarioRequest, TrafficScenario, VoteContributionRequest,
    VoteContributionResponse, WeatherSnapshot,
};
use crate::routing::compute_routes;
use crate::timetable::{current_ist_clock, format_hhmm, parse_hhmm, SuburbanTimetable};
use crate::walk_router::WalkRouter;

/// Lookups against free public services per client and 15 minutes.
const ENRICH_PER_CLIENT: i64 = 20;
/// Enrichments running at once, across all clients.
pub const ENRICH_CONCURRENCY: usize = 3;

pub struct LiveState {
    /// City-wide default, used when a viewer has not picked their own.
    pub scenario: TrafficScenario,
    pub overlays: OverlaySet,
    pub active_reports_count: usize,
}

pub struct AppState {
    /// Shared so slow readers can hold a version without copying or locking it.
    pub graph: RwLock<Arc<TransitGraph>>,
    pub network: RwLock<Arc<NetworkSnapshot>>,
    pub enrich_slots: Semaphore,
    pub timetable: Arc<SuburbanTimetable>,
    pub walk_router: Arc<WalkRouter>,
    pub db: Database,
    pub live: RwLock<LiveState>,
    pub weather: RwLock<Option<WeatherSnapshot>>,
    pub events: broadcast::Sender<LiveEvent>,
    /// Serializes overlay rebuilds so a stale one can never overwrite a newer graph's overlays.
    pub refresh_lock: Mutex<()>,
    pub client_ip_header: Option<HeaderName>,
    pub admin_token: Option<String>,
}

impl AppState {
    /// Recomputes overlays and notifies every connected client.
    pub async fn refresh_overlays(&self, event_type: &str) -> Result<(), String> {
        let _guard = self.refresh_lock.lock().await;
        self.recompute_overlays().await?;
        self.broadcast(event_type).await;
        Ok(())
    }

    /// Periodic refresh so expired reports stop affecting routing. Clients are only
    /// notified when the report count changed, as each event makes them reload the network.
    pub async fn expire_reports(&self) -> Result<(), String> {
        let _guard = self.refresh_lock.lock().await;
        let before = self.live.read().await.active_reports_count;
        self.recompute_overlays().await?;
        if self.live.read().await.active_reports_count != before {
            self.broadcast("reports_updated").await;
        }
        Ok(())
    }

    /// Adds an approved contribution to the live graph. Everything is prepared on a copy and
    /// swapped in at once, so a failure changes nothing and readers never see a graph whose
    /// edges and overlays disagree.
    async fn publish_contribution(&self, rec: &ContributionRecord) -> Result<(), String> {
        let _guard = self.refresh_lock.lock().await;
        let reports = self.db.list_active_reports()?;
        let mut next = TransitGraph::clone(&*self.graph.read().await);
        let rec = rec.clone();
        let (next, overlays, snapshot, reports_count) = tokio::task::spawn_blocking(move || {
            next.apply_approved_contribution(&rec)?;
            let overlays = OverlaySet::compute(&next, &reports);
            let snapshot = NetworkSnapshot::build(&next)?;
            Ok::<_, String>((next, overlays, snapshot, reports.len()))
        })
        .await
        .map_err(|e| e.to_string())??;
        {
            let mut live = self.live.write().await;
            let mut graph = self.graph.write().await;
            *graph = Arc::new(next);
            live.overlays = overlays;
            live.active_reports_count = reports_count;
        }
        *self.network.write().await = Arc::new(snapshot);
        self.broadcast("network_updated").await;
        Ok(())
    }

    /// Callers must hold `refresh_lock`.
    async fn recompute_overlays(&self) -> Result<(), String> {
        let scenario = self.db.get_scenario()?;
        let reports = self.db.list_active_reports()?;
        let overlays = OverlaySet::compute(&*self.graph.read().await, &reports);
        let mut live = self.live.write().await;
        live.scenario = scenario;
        live.overlays = overlays;
        live.active_reports_count = reports.len();
        Ok(())
    }

    async fn broadcast(&self, event_type: &str) {
        let live = self.live.read().await;
        let _ = self.events.send(LiveEvent {
            event_type: event_type.to_string(),
            scenario: live.scenario,
            active_reports_count: live.active_reports_count,
        });
    }
}

pub async fn health(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let live = state.live.read().await;
    let graph = state.graph.read().await;
    Json(serde_json::json!({
        "status": "ok",
        "appVersion": env!("CARGO_PKG_VERSION"),
        "city": graph.city,
        "nodes": graph.nodes.len(),
        "edges": graph.edges.len(),
        "scenario": live.scenario,
        "activeReports": live.active_reports_count
    }))
}

async fn build_stats_json(state: &Arc<AppState>, visitor_count: i64) -> serde_json::Value {
    let live = state.live.read().await;
    let graph = state.graph.read().await;
    let mut route_ids = std::collections::HashSet::new();
    let mut metro_routes = std::collections::HashSet::new();
    let mut rail_routes = std::collections::HashSet::new();
    let mut bus_routes = std::collections::HashSet::new();
    let mut auto_routes = std::collections::HashSet::new();
    for e in &graph.edges {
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
        "nodesCount": graph.nodes.len(),
        "edgesCount": graph.edges.len(),
        "routesCount": route_ids.len(),
        "metroRoutesCount": metro_routes.len(),
        "railRoutesCount": rail_routes.len(),
        "busRoutesCount": bus_routes.len(),
        "autoRoutesCount": auto_routes.len(),
        "activeReportsCount": live.active_reports_count,
        "scenario": live.scenario,
        "appVersion": env!("CARGO_PKG_VERSION"),
        "version": graph.version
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

pub async fn get_network(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> impl IntoResponse {
    let snapshot = Arc::clone(&*state.network.read().await);
    snapshot.respond(&headers)
}

#[derive(Deserialize)]
pub struct ScenarioQuery {
    /// Lets a viewer preview a scenario without changing it for anyone else.
    pub scenario: Option<TrafficScenario>,
}

/// The small, fast-changing part of the network: only edges that differ from their baseline.
pub async fn get_network_live(
    State(state): State<Arc<AppState>>,
    Query(q): Query<ScenarioQuery>,
) -> impl IntoResponse {
    let live = state.live.read().await;
    let scenario = q.scenario.unwrap_or(live.scenario);
    let edges = live
        .overlays
        .get(scenario)
        .iter()
        .filter(|o| {
            o.status != EdgeStatus::Active || o.time_multiplier != 1.0 || o.report_count > 0
        })
        .map(|o| {
            let edge = LiveEdge {
                status: o.status,
                time_multiplier: (o.time_multiplier * 100.0).round() / 100.0,
                report_count: o.report_count,
            };
            (o.edge_id.as_str(), edge)
        })
        .collect();
    Json(NetworkLiveResponse { scenario, edges }).into_response()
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
    let graph = state.graph.read().await;
    let matches = graph.search_nodes(&query.q, query.limit.min(30));
    Json(matches)
}

pub async fn post_route(
    State(state): State<Arc<AppState>>,
    Json(req): Json<RouteRequest>,
) -> impl IntoResponse {
    let mut res = {
        let live = state.live.read().await;
        let graph = state.graph.read().await;
        let scenario = req.scenario.unwrap_or(live.scenario);
        compute_routes(
            &graph,
            live.overlays.get(scenario),
            &state.timetable,
            scenario,
            live.active_reports_count,
            &req,
        )
    };
    // Upgrade straight-line access/egress/direct walking legs to street-following paths
    // without holding read locks on graph/live state during network I/O.
    state.walk_router.enrich_routes(&mut res.routes).await;
    Json(res)
}

pub async fn get_rail_stats(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    Json(state.timetable.stats_json())
}

#[derive(Deserialize)]
pub struct RailTrainsQuery {
    pub from: String,
    pub to: String,
    pub day: Option<u8>,
    pub after: Option<String>,
    #[serde(default = "default_rail_limit")]
    pub limit: usize,
}
fn default_rail_limit() -> usize {
    25
}

pub async fn get_rail_trains(
    State(state): State<Arc<AppState>>,
    Query(q): Query<RailTrainsQuery>,
) -> impl IntoResponse {
    let (now_min, now_dow) = current_ist_clock();
    let day = q.day.filter(|&d| d < 7).unwrap_or(now_dow);
    let after_min = q.after.as_deref().and_then(parse_hhmm).unwrap_or(now_min);
    let from_code = state
        .timetable
        .node_to_code
        .get(&q.from)
        .map(|s| s.as_str())
        .unwrap_or(q.from.as_str());
    let to_code = state
        .timetable
        .node_to_code
        .get(&q.to)
        .map(|s| s.as_str())
        .unwrap_or(q.to.as_str());
    let trains = state
        .timetable
        .query_trains(from_code, to_code, day, after_min, q.limit.min(80));
    Json(serde_json::json!({
        "from": from_code.to_uppercase(),
        "to": to_code.to_uppercase(),
        "day": day,
        "after": format_hhmm(after_min),
        "count": trains.len(),
        "trains": trains,
    }))
}

pub async fn get_conditions(
    State(state): State<Arc<AppState>>,
    Query(q): Query<ScenarioQuery>,
) -> impl IntoResponse {
    let live = state.live.read().await;
    let scenario = q.scenario.unwrap_or(live.scenario);
    let overlays = live.overlays.get(scenario);
    let active_reports = state.db.list_active_reports().unwrap_or_default();
    let congested_edges_count = overlays
        .iter()
        .filter(|o| o.status == EdgeStatus::Congested)
        .count();
    let diverted_edges_count = overlays
        .iter()
        .filter(|o| o.status == EdgeStatus::Diverted)
        .count();
    let suspended_edges_count = overlays
        .iter()
        .filter(|o| o.status == EdgeStatus::Suspended)
        .count();

    let scenarios = TrafficScenario::ALL
    .into_iter()
    .map(|s| ScenarioInfo {
        id: s,
        label: s.label().to_string(),
        description: s.description().to_string(),
    })
    .collect();

    let weather = state.weather.read().await.clone();

    Json(ConditionsResponse {
        scenario,
        scenario_label: scenario.label().to_string(),
        scenario_description: scenario.description().to_string(),
        scenarios,
        active_reports,
        congested_edges_count,
        suspended_edges_count,
        diverted_edges_count,
        weather,
    })
}

/// Changes the city-wide default for everyone, so it needs the admin token.
pub async fn set_scenario(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<SetScenarioRequest>,
) -> impl IntoResponse {
    if let Err(denied) = require_admin(&state, &headers) {
        return *denied;
    }
    if let Err(err) = state.db.set_scenario(req.scenario) {
        return (StatusCode::INTERNAL_SERVER_ERROR, err).into_response();
    }
    if let Err(err) = state.refresh_overlays("scenario_updated").await {
        return (StatusCode::INTERNAL_SERVER_ERROR, err).into_response();
    }
    get_conditions(State(state), Query(ScenarioQuery { scenario: None }))
        .await
        .into_response()
}

pub async fn list_reports(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    match state.db.list_active_reports() {
        Ok(reports) => Json(reports).into_response(),
        Err(err) => (StatusCode::INTERNAL_SERVER_ERROR, err).into_response(),
    }
}

pub async fn create_report(
    State(state): State<Arc<AppState>>,
    ClientKey(client_key): ClientKey,
    Json(mut req): Json<CreateReportRequest>,
) -> impl IntoResponse {
    if let Err(msg) = state.graph.read().await.sanitize_report(&mut req) {
        return (StatusCode::BAD_REQUEST, msg).into_response();
    }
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
    ClientKey(voter_key): ClientKey,
    Path(id): Path<String>,
) -> impl IntoResponse {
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
    ClientKey(voter_key): ClientKey,
    Path(id): Path<String>,
) -> impl IntoResponse {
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

// ---- Community Contributions & Peer Review ----

pub async fn enrich_contribution_handler(
    State(state): State<Arc<AppState>>,
    ClientKey(client_key): ClientKey,
    Json(req): Json<EnrichContributionRequest>,
) -> impl IntoResponse {
    if let Err(msg) = validate_enrich_request(&req) {
        return (StatusCode::BAD_REQUEST, msg).into_response();
    }
    match state
        .db
        .take_rate_slot(&format!("enrich:{client_key}"), ENRICH_PER_CLIENT)
    {
        Ok(true) => {}
        Ok(false) => {
            return (
                StatusCode::TOO_MANY_REQUESTS,
                "Too many lookups recently. Please wait a few minutes.",
            )
                .into_response()
        }
        Err(err) => return (StatusCode::INTERNAL_SERVER_ERROR, err).into_response(),
    }
    let Ok(_slot) = state.enrich_slots.try_acquire() else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            "The lookup service is busy. Please try again in a moment.",
        )
            .into_response();
    };
    let graph = Arc::clone(&*state.graph.read().await);
    Json(enrich_contribution(&graph, &req).await).into_response()
}

pub async fn create_contribution_handler(
    State(state): State<Arc<AppState>>,
    ClientKey(submitter_key): ClientKey,
    Json(req): Json<CreateContributionRequest>,
) -> impl IntoResponse {
    if let Err(msg) = validate_contribution_text(&req) {
        return (StatusCode::BAD_REQUEST, msg).into_response();
    }
    let check = state.graph.read().await.check_contribution(
        req.kind,
        req.mode,
        req.route_id.as_deref(),
        &req.stops,
    );
    if let Err(msg) = check {
        return (StatusCode::BAD_REQUEST, msg).into_response();
    }
    match state
        .db
        .create_contribution(&req, &submitter_key, confirm_threshold())
    {
        Ok(rec) => (StatusCode::CREATED, Json(rec)).into_response(),
        Err(ReportSubmitError::RateLimited(msg)) => {
            (StatusCode::TOO_MANY_REQUESTS, msg).into_response()
        }
        Err(ReportSubmitError::Db(err)) => (StatusCode::INTERNAL_SERVER_ERROR, err).into_response(),
    }
}

#[derive(Deserialize)]
pub struct ContribQuery {
    pub status: Option<String>,
}

pub async fn list_contributions_handler(
    State(state): State<Arc<AppState>>,
    Query(q): Query<ContribQuery>,
) -> impl IntoResponse {
    match state.db.list_contributions(q.status.as_deref()) {
        Ok(list) => Json(list).into_response(),
        Err(err) => (StatusCode::INTERNAL_SERVER_ERROR, err).into_response(),
    }
}

pub async fn vote_contribution_handler(
    State(state): State<Arc<AppState>>,
    ClientKey(voter_key): ClientKey,
    Path(id): Path<String>,
    Json(req): Json<VoteContributionRequest>,
) -> impl IntoResponse {
    if req.vote != "approve" && req.vote != "reject" {
        return (StatusCode::BAD_REQUEST, "Vote must be 'approve' or 'reject'.").into_response();
    }
    match state.db.vote_contribution(&id, &voter_key, &req.vote) {
        Ok(ContribVoteOutcome::Applied(record)) => (
            StatusCode::OK,
            Json(VoteContributionResponse {
                contribution: record,
            }),
        )
            .into_response(),
        Ok(ContribVoteOutcome::Duplicate) => (
            StatusCode::CONFLICT,
            "You have already reviewed this submission (or it is closed).",
        )
            .into_response(),
        Ok(ContribVoteOutcome::NotFound) => {
            (StatusCode::NOT_FOUND, "Contribution not found.").into_response()
        }
        Err(err) => (StatusCode::INTERNAL_SERVER_ERROR, err).into_response(),
    }
}

fn require_admin(state: &AppState, headers: &HeaderMap) -> Result<(), Box<Response>> {
    let denied = match state.admin_token.as_deref() {
        None => (StatusCode::SERVICE_UNAVAILABLE, "Admin API is not configured."),
        Some(token) if !is_admin(headers, token) => {
            (StatusCode::UNAUTHORIZED, "Invalid admin token.")
        }
        Some(_) => return Ok(()),
    };
    Err(Box::new(denied.into_response()))
}

/// Lets the admin page check a token before showing its tools.
pub async fn admin_session(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> impl IntoResponse {
    match require_admin(&state, &headers) {
        Ok(()) => Json(serde_json::json!({ "ok": true })).into_response(),
        Err(denied) => *denied,
    }
}

/// Final say on a contribution. Community votes are advisory because anonymous voters can be
/// faked; only the holder of `ADMIN_TOKEN` can change the live network.
pub async fn decide_contribution_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(req): Json<DecideContributionRequest>,
) -> impl IntoResponse {
    if let Err(denied) = require_admin(&state, &headers) {
        return *denied;
    }
    let approve = match req.decision.as_str() {
        "approve" => true,
        "reject" => false,
        _ => {
            return (
                StatusCode::BAD_REQUEST,
                "Decision must be 'approve' or 'reject'.",
            )
                .into_response()
        }
    };

    if approve {
        let pending = match state.db.get_contribution(&id) {
            Ok(rec) => rec,
            Err(err) => return (StatusCode::INTERNAL_SERVER_ERROR, err).into_response(),
        };
        if let Some(rec) = pending {
            let check = state.graph.read().await.check_contribution(
                rec.kind,
                rec.mode,
                rec.route_id.as_deref(),
                &rec.stops,
            );
            if let Err(msg) = check {
                return (StatusCode::UNPROCESSABLE_ENTITY, msg).into_response();
            }
        }
    }

    match state.db.decide_contribution(&id, approve) {
        Ok(ContribDecisionOutcome::Applied(record)) => {
            if approve {
                if let Err(err) = state.publish_contribution(&record).await {
                    return (StatusCode::INTERNAL_SERVER_ERROR, err).into_response();
                }
            }
            Json(record).into_response()
        }
        Ok(ContribDecisionOutcome::AlreadyDecided) => (
            StatusCode::CONFLICT,
            "This contribution has already been decided.",
        )
            .into_response(),
        Ok(ContribDecisionOutcome::NotFound) => {
            (StatusCode::NOT_FOUND, "Contribution not found.").into_response()
        }
        Err(err) => (StatusCode::INTERNAL_SERVER_ERROR, err).into_response(),
    }
}

pub async fn export_contributions_handler(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    match state.db.list_approved_contributions() {
        Ok(list) => Json(list).into_response(),
        Err(err) => (StatusCode::INTERNAL_SERVER_ERROR, err).into_response(),
    }
}
