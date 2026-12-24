use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransportMode {
    Metro,
    Rail,
    Bus,
    Auto,
    Walk,
}

impl TransportMode {
    pub fn as_u8(self) -> u8 {
        match self {
            TransportMode::Metro => 1,
            TransportMode::Rail => 2,
            TransportMode::Bus => 3,
            TransportMode::Auto => 4,
            TransportMode::Walk => 5,
        }
    }

    pub fn is_road(self) -> bool {
        matches!(self, TransportMode::Bus | TransportMode::Auto)
    }

    pub fn label(self) -> &'static str {
        match self {
            TransportMode::Metro => "Metro",
            TransportMode::Rail => "Suburban Rail",
            TransportMode::Bus => "Bus",
            TransportMode::Auto => "Auto",
            TransportMode::Walk => "Walk",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NodeType {
    Metro,
    Rail,
    BusStop,
    AutoStand,
    Hub,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LatLng {
    pub lat: f64,
    pub lng: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bounds {
    pub min_lat: f64,
    pub max_lat: f64,
    pub min_lng: f64,
    pub max_lng: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransitNode {
    pub id: String,
    pub name: String,
    pub lat: f64,
    pub lng: f64,
    #[serde(rename = "type")]
    pub node_type: NodeType,
    pub zone: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub ac_available: bool,
    #[serde(default)]
    pub step_free: bool,
    #[serde(default)]
    pub covered: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransitEdge {
    pub id: String,
    pub from: String,
    pub to: String,
    pub mode: TransportMode,
    pub route_id: String,
    pub route_name: String,
    pub line_color: String,
    pub base_time_min: f64,
    pub distance_km: f64,
    pub fare_inr: f64,
    #[serde(default)]
    pub boarding_fare_inr: f64,
    #[serde(default)]
    pub ac: bool,
    #[serde(default)]
    pub luggage_friendly: bool,
    #[serde(default)]
    pub frequency_min: f64,
    #[serde(default = "default_reliability")]
    pub reliability_score: f64,
    #[serde(default)]
    pub corridor: String,
    #[serde(default)]
    pub polyline: Option<Vec<LatLng>>,
}

fn default_reliability() -> f64 {
    0.8
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkFile {
    pub city: String,
    pub version: String,
    pub generated_at: String,
    pub bounds: Bounds,
    pub nodes: Vec<TransitNode>,
    pub edges: Vec<TransitEdge>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RouteObjective {
    Fastest,
    Cheapest,
    Shortest,
    Comfort,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrafficScenario {
    Normal,
    OfficePeak,
    HeavyMonsoon,
    NightSparse,
}

impl TrafficScenario {
    /// In declaration order, so `scenario as usize` is its position here.
    pub const ALL: [Self; 4] = [
        Self::Normal,
        Self::OfficePeak,
        Self::HeavyMonsoon,
        Self::NightSparse,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            TrafficScenario::Normal => "normal",
            TrafficScenario::OfficePeak => "office_peak",
            TrafficScenario::HeavyMonsoon => "heavy_monsoon",
            TrafficScenario::NightSparse => "night_sparse",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "office_peak" => TrafficScenario::OfficePeak,
            "heavy_monsoon" => TrafficScenario::HeavyMonsoon,
            "night_sparse" => TrafficScenario::NightSparse,
            _ => TrafficScenario::Normal,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            TrafficScenario::Normal => "Normal Traffic",
            TrafficScenario::OfficePeak => "Office Peak (Rush Hour)",
            TrafficScenario::HeavyMonsoon => "Heavy Monsoon",
            TrafficScenario::NightSparse => "Late Night",
        }
    }

    pub fn description(self) -> &'static str {
        match self {
            TrafficScenario::Normal => "Standard daytime speeds across roads, metro, and rail.",
            TrafficScenario::OfficePeak => "Heavy road congestion across EM Bypass, VIP Rd, and Central Kolkata; Metro unaffected.",
            TrafficScenario::HeavyMonsoon => "Severe waterlogging & slow arterial roads; elevated disruption risk on private buses and autos.",
            TrafficScenario::NightSparse => "Clearer roads with reduced frequencies on buses, autos, and suburban rail.",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EdgeStatus {
    Active,
    Congested,
    Diverted,
    Suspended,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EdgeOverlay {
    pub edge_id: String,
    pub time_multiplier: f64,
    pub wait_multiplier: f64,
    pub status: EdgeStatus,
    pub confidence: f64,
    pub report_count: usize,
    pub advisories: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReportIssueType {
    Congestion,
    Waterlogging,
    Roadblock,
    Diversion,
    ServiceSuspended,
}

impl ReportIssueType {
    pub fn as_str(self) -> &'static str {
        match self {
            ReportIssueType::Congestion => "congestion",
            ReportIssueType::Waterlogging => "waterlogging",
            ReportIssueType::Roadblock => "roadblock",
            ReportIssueType::Diversion => "diversion",
            ReportIssueType::ServiceSuspended => "service_suspended",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "waterlogging" => ReportIssueType::Waterlogging,
            "roadblock" => ReportIssueType::Roadblock,
            "diversion" => ReportIssueType::Diversion,
            "service_suspended" => ReportIssueType::ServiceSuspended,
            _ => ReportIssueType::Congestion,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            ReportIssueType::Congestion => "Heavy Congestion",
            ReportIssueType::Waterlogging => "Waterlogging",
            ReportIssueType::Roadblock => "Roadblock",
            ReportIssueType::Diversion => "Route Diversion",
            ReportIssueType::ServiceSuspended => "Service Suspended",
        }
    }

    pub fn ttl_minutes(self) -> i64 {
        match self {
            ReportIssueType::Congestion => 45,
            ReportIssueType::Diversion => 90,
            ReportIssueType::Waterlogging => 120,
            ReportIssueType::Roadblock => 120,
            ReportIssueType::ServiceSuspended => 180,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransitReport {
    pub id: String,
    pub edge_ids: Vec<String>,
    pub route_id: Option<String>,
    pub route_name: String,
    pub corridor: String,
    pub lat: f64,
    pub lng: f64,
    pub issue_type: ReportIssueType,
    pub comment: String,
    pub upvotes: i64,
    pub resolved_votes: i64,
    #[serde(default)]
    pub near_scene: bool,
    #[serde(default)]
    pub weather_confirmed: bool,
    #[serde(default = "default_confirm_count")]
    pub confirm_count: i64,
    pub status: String,
    pub created_at: String,
    pub expires_at: String,
}

fn default_confirm_count() -> i64 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateReportResponse {
    pub report: TransitReport,
    pub merged: bool,
    pub near_scene: bool,
    pub weather_confirmed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WeatherSnapshot {
    pub precipitation_mm: f64,
    pub rain_mm: f64,
    pub weather_code: i32,
    pub is_raining: bool,
    pub summary: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateReportRequest {
    #[serde(default)]
    pub edge_ids: Vec<String>,
    pub route_id: Option<String>,
    pub route_name: Option<String>,
    pub corridor: Option<String>,
    pub lat: f64,
    pub lng: f64,
    pub reporter_lat: Option<f64>,
    pub reporter_lng: Option<f64>,
    pub issue_type: ReportIssueType,
    #[serde(default)]
    pub comment: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteRequest {
    pub origin: LatLng,
    pub destination: LatLng,
    pub origin_name: Option<String>,
    pub destination_name: Option<String>,
    #[serde(default = "default_objective")]
    pub preferred_objective: RouteObjective,
    #[serde(default)]
    pub avoid_modes: Vec<TransportMode>,
    #[serde(default)]
    pub luggage: bool,
    #[serde(default)]
    pub prefer_ac: bool,
    /// Optional departure time in IST ("HH:MM"). Defaults to current IST clock.
    #[serde(default)]
    pub depart_at: Option<String>,
    /// Optional weekday (0=Sun..6=Sat). Defaults to current IST weekday.
    #[serde(default)]
    pub day_of_week: Option<u8>,
    /// Traffic scenario to plan with. Defaults to the city-wide one.
    #[serde(default)]
    pub scenario: Option<TrafficScenario>,
}

fn default_objective() -> RouteObjective {
    RouteObjective::Fastest
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteStop {
    pub id: String,
    pub name: String,
    pub lat: f64,
    pub lng: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteLeg {
    pub mode: TransportMode,
    pub route_id: String,
    pub route_name: String,
    pub line_color: String,
    pub corridor: String,
    pub from: RouteStop,
    pub to: RouteStop,
    pub stops: Vec<RouteStop>,
    pub stop_count: usize,
    pub distance_km: f64,
    pub base_time_min: f64,
    pub live_time_min: f64,
    pub wait_time_min: f64,
    pub fare_inr: f64,
    pub ac: bool,
    pub luggage_friendly: bool,
    pub status: EdgeStatus,
    pub confidence: f64,
    pub advisories: Vec<String>,
    pub edge_ids: Vec<String>,
    pub polyline: Vec<LatLng>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub train_no: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub train_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_departure: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arrival_time: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub days_label: Option<String>,
    #[serde(default)]
    pub is_galloping: bool,
    #[serde(default)]
    pub ladies_special: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub timetable_source: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteOption {
    pub id: String,
    pub label: String,
    pub primary_objective: RouteObjective,
    pub total_time_min: f64,
    pub base_time_min: f64,
    pub delay_min: f64,
    pub total_distance_km: f64,
    pub total_fare_inr: f64,
    pub transfers: usize,
    pub walk_distance_km: f64,
    pub modes_used: Vec<TransportMode>,
    pub ac_share_pct: u32,
    pub reliability_pct: u32,
    pub traffic_risk: String,
    pub luggage_friendly: bool,
    pub has_disruption: bool,
    pub badges: Vec<String>,
    pub trade_off_summary: String,
    pub legs: Vec<RouteLeg>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteResponse {
    pub scenario: TrafficScenario,
    pub scenario_label: String,
    pub active_reports_count: usize,
    pub origin_snapped_count: usize,
    pub destination_snapped_count: usize,
    pub depart_at_ist: String,
    pub day_of_week: u8,
    pub rail_timetable_loaded: bool,
    pub routes: Vec<RouteOption>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkEdgeView {
    pub id: String,
    pub from: String,
    pub to: String,
    pub mode: TransportMode,
    pub route_id: String,
    pub route_name: String,
    pub line_color: String,
    pub corridor: String,
    pub status: EdgeStatus,
    pub time_multiplier: f64,
    pub base_time_min: f64,
    pub live_time_min: f64,
    pub distance_km: f64,
    pub fare_inr: f64,
    pub ac: bool,
    pub report_count: usize,
    pub polyline: Vec<LatLng>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkResponse {
    pub city: String,
    pub version: String,
    pub bounds: Bounds,
    pub scenario: TrafficScenario,
    pub nodes: Vec<TransitNode>,
    pub edges: Vec<NetworkEdgeView>,
}

/// Current state of one edge that differs from its baseline.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveEdge {
    pub status: EdgeStatus,
    pub time_multiplier: f64,
    pub report_count: usize,
}

#[derive(Debug, Serialize)]
pub struct NetworkLiveResponse<'a> {
    pub scenario: TrafficScenario,
    /// Keyed by edge id; edges at their baseline are left out.
    pub edges: std::collections::BTreeMap<&'a str, LiveEdge>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConditionsResponse {
    pub scenario: TrafficScenario,
    pub scenario_label: String,
    pub scenario_description: String,
    pub scenarios: Vec<ScenarioInfo>,
    pub active_reports: Vec<TransitReport>,
    pub congested_edges_count: usize,
    pub suspended_edges_count: usize,
    pub diverted_edges_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub weather: Option<WeatherSnapshot>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenarioInfo {
    pub id: TrafficScenario,
    pub label: String,
    pub description: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetScenarioRequest {
    pub scenario: TrafficScenario,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveEvent {
    pub event_type: String,
    pub scenario: TrafficScenario,
    pub active_reports_count: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ContributionKind {
    AddRoute,
    CorrectRoute,
    AddStop,
}

impl ContributionKind {
    pub fn as_str(self) -> &'static str {
        match self {
            ContributionKind::AddRoute => "add_route",
            ContributionKind::CorrectRoute => "correct_route",
            ContributionKind::AddStop => "add_stop",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "correct_route" => ContributionKind::CorrectRoute,
            "add_stop" => ContributionKind::AddStop,
            _ => ContributionKind::AddRoute,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftStop {
    pub id: Option<String>,
    pub name: String,
    pub lat: f64,
    pub lng: f64,
    pub zone: String,
    pub node_type: NodeType,
    /// One of: "user", "graph", "osm", "suggested", "unresolved"
    pub source: String,
    pub confidence: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerificationSource {
    pub title: String,
    pub url: String,
    pub snippet: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnrichContributionRequest {
    pub kind: ContributionKind,
    pub mode: TransportMode,
    pub route_id: Option<String>,
    pub route_code: Option<String>,
    pub route_name: Option<String>,
    pub corridor: Option<String>,
    #[serde(default)]
    pub ac: bool,
    #[serde(default = "default_true")]
    pub bidirectional: bool,
    #[serde(default)]
    pub stop_names: Vec<String>,
    pub area_hint: Option<String>,
    pub stop_lat: Option<f64>,
    pub stop_lng: Option<f64>,
    #[serde(default)]
    pub notes: String,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnrichContributionResponse {
    pub kind: ContributionKind,
    pub mode: TransportMode,
    pub route_id: String,
    pub route_code: String,
    pub route_name: String,
    pub corridor: String,
    pub zone: String,
    pub ac: bool,
    pub bidirectional: bool,
    pub stops: Vec<DraftStop>,
    pub sources: Vec<VerificationSource>,
    pub warnings: Vec<String>,
    pub confidence_score: u32,
    pub notes: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateContributionRequest {
    pub kind: ContributionKind,
    pub mode: TransportMode,
    pub route_id: Option<String>,
    pub route_code: Option<String>,
    pub route_name: String,
    pub corridor: String,
    pub zone: String,
    #[serde(default)]
    pub ac: bool,
    #[serde(default = "default_true")]
    pub bidirectional: bool,
    pub stops: Vec<DraftStop>,
    #[serde(default)]
    pub sources: Vec<VerificationSource>,
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContributionRecord {
    pub id: String,
    pub kind: ContributionKind,
    pub mode: TransportMode,
    pub route_id: Option<String>,
    pub route_code: String,
    pub route_name: String,
    pub corridor: String,
    pub zone: String,
    pub ac: bool,
    pub bidirectional: bool,
    pub stops: Vec<DraftStop>,
    pub sources: Vec<VerificationSource>,
    pub notes: String,
    /// One of: "pending_review", "approved", "rejected"
    pub status: String,
    pub approvals: i64,
    pub rejections: i64,
    pub confirm_threshold: i64,
    pub created_at: String,
    pub approved_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoteContributionRequest {
    /// "approve" or "reject"
    pub vote: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoteContributionResponse {
    pub contribution: ContributionRecord,
}

#[derive(Debug, Clone, Deserialize)]
pub struct DecideContributionRequest {
    /// "approve" or "reject"
    pub decision: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchMissRequest {
    pub query: String,
    /// Where the search happened: "planner", "directory", "report", or "api"
    #[serde(default = "default_search_surface")]
    pub surface: String,
    /// Why it was recorded: "no_results" or "abandoned"
    #[serde(default = "default_search_reason")]
    pub reason: String,
}

fn default_search_surface() -> String {
    "planner".to_string()
}

fn default_search_reason() -> String {
    "no_results".to_string()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchMissRecord {
    pub normalized_query: String,
    pub sample_query: String,
    pub surface: String,
    pub reason: String,
    pub miss_count: i64,
    pub last_seen_at: String,
}
