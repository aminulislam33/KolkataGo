export type TransportMode = 'metro' | 'rail' | 'bus' | 'auto' | 'walk';
export type NodeType = 'metro' | 'rail' | 'bus_stop' | 'auto_stand' | 'hub';
export type RouteObjective = 'fastest' | 'cheapest' | 'shortest' | 'comfort';
export type TrafficScenario = 'normal' | 'office_peak' | 'heavy_monsoon' | 'night_sparse';
export type EdgeStatus = 'active' | 'congested' | 'diverted' | 'suspended';
export type ReportIssueType =
  | 'congestion'
  | 'waterlogging'
  | 'roadblock'
  | 'diversion'
  | 'service_suspended';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface PlacePoint {
  name: string;
  lat: number;
  lng: number;
  source: 'gps' | 'node' | 'map' | 'geocode';
  nodeId?: string;
}

export interface TransitNode {
  id: string;
  name: string;
  lat: number;
  lng: number;
  type: NodeType;
  zone: string;
  aliases: string[];
  acAvailable: boolean;
  stepFree: boolean;
  covered: boolean;
}

export interface NetworkEdgeView {
  id: string;
  from: string;
  to: string;
  mode: TransportMode;
  routeId: string;
  routeName: string;
  lineColor: string;
  corridor: string;
  status: EdgeStatus;
  timeMultiplier: number;
  baseTimeMin: number;
  liveTimeMin: number;
  distanceKm: number;
  fareInr: number;
  ac: boolean;
  reportCount: number;
  polyline: LatLng[];
}

export interface NetworkResponse {
  city: string;
  version: string;
  bounds: {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
  };
  scenario: TrafficScenario;
  nodes: TransitNode[];
  edges: NetworkEdgeView[];
}

/** Edges whose current state differs from the baseline in `NetworkResponse`, keyed by edge id. */
export interface NetworkLiveResponse {
  scenario: TrafficScenario;
  edges: Record<string, Pick<NetworkEdgeView, 'status' | 'timeMultiplier' | 'reportCount'>>;
}

export interface RouteStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export interface RouteLeg {
  mode: TransportMode;
  routeId: string;
  routeName: string;
  lineColor: string;
  corridor: string;
  from: RouteStop;
  to: RouteStop;
  stops: RouteStop[];
  stopCount: number;
  distanceKm: number;
  baseTimeMin: number;
  liveTimeMin: number;
  waitTimeMin: number;
  fareInr: number;
  ac: boolean;
  luggageFriendly: boolean;
  status: EdgeStatus;
  confidence: number;
  advisories: string[];
  edgeIds: string[];
  polyline: LatLng[];
  trainNo?: string;
  trainName?: string;
  nextDeparture?: string;
  arrivalTime?: string;
  daysLabel?: string;
  isGalloping?: boolean;
  ladiesSpecial?: boolean;
  timetableSource?: string;
}

export interface RouteOption {
  id: string;
  label: string;
  primaryObjective: RouteObjective;
  totalTimeMin: number;
  baseTimeMin: number;
  delayMin: number;
  totalDistanceKm: number;
  totalFareInr: number;
  transfers: number;
  walkDistanceKm: number;
  modesUsed: TransportMode[];
  acSharePct: number;
  reliabilityPct: number;
  trafficRisk: 'Low' | 'Moderate' | 'High';
  luggageFriendly: boolean;
  hasDisruption: boolean;
  badges: string[];
  tradeOffSummary: string;
  legs: RouteLeg[];
}

export interface RouteResponse {
  scenario: TrafficScenario;
  scenarioLabel: string;
  activeReportsCount: number;
  originSnappedCount: number;
  destinationSnappedCount: number;
  departAtIst?: string;
  dayOfWeek?: number;
  railTimetableLoaded?: boolean;
  routes: RouteOption[];
}

export interface RouteRequest {
  origin: LatLng;
  destination: LatLng;
  originName?: string;
  destinationName?: string;
  preferredObjective: RouteObjective;
  avoidModes: TransportMode[];
  luggage: boolean;
  preferAc: boolean;
  departAt?: string;
  dayOfWeek?: number;
  scenario?: TrafficScenario;
}

export interface RailTrainSummary {
  trainNo: string;
  name: string;
  zone: string;
  origin: string;
  destination: string;
  fromStation: string;
  toStation: string;
  depTime: string;
  arrTime: string;
  durationMin: number;
  daysLabel: string;
  ac: boolean;
  ladiesSpecial: boolean;
  isGalloping: boolean;
  corridorInterpolated: boolean;
}

export interface RailTrainsResponse {
  from: string;
  to: string;
  day: number;
  after: string;
  count: number;
  trains: RailTrainSummary[];
}

export interface TransitReport {
  id: string;
  edgeIds: string[];
  routeId: string | null;
  routeName: string;
  corridor: string;
  lat: number;
  lng: number;
  issueType: ReportIssueType;
  comment: string;
  upvotes: number;
  resolvedVotes: number;
  nearScene?: boolean;
  weatherConfirmed?: boolean;
  confirmCount?: number;
  status: string;
  createdAt: string;
  expiresAt: string;
}

export interface WeatherSnapshot {
  precipitationMm: number;
  rainMm: number;
  weatherCode: number;
  isRaining: boolean;
  summary: string;
  updatedAt: string;
}

export interface CreateReportResponse {
  report: TransitReport;
  merged: boolean;
  nearScene: boolean;
  weatherConfirmed: boolean;
}

export interface ScenarioInfo {
  id: TrafficScenario;
  label: string;
  description: string;
}

export interface ConditionsResponse {
  scenario: TrafficScenario;
  scenarioLabel: string;
  scenarioDescription: string;
  scenarios: ScenarioInfo[];
  activeReports: TransitReport[];
  congestedEdgesCount: number;
  suspendedEdgesCount: number;
  divertedEdgesCount: number;
  weather?: WeatherSnapshot;
}

export interface CreateReportRequest {
  edgeIds: string[];
  routeId?: string | null;
  routeName?: string;
  corridor?: string;
  lat: number;
  lng: number;
  reporterLat?: number;
  reporterLng?: number;
  issueType: ReportIssueType;
  comment: string;
}

export interface SiteStats {
  visitorCount: number;
  nodesCount: number;
  edgesCount: number;
  routesCount: number;
  metroRoutesCount: number;
  railRoutesCount: number;
  busRoutesCount: number;
  autoRoutesCount: number;
  activeReportsCount: number;
  scenario: TrafficScenario;
  appVersion?: string;
  version: string;
}

export type AppPage = 'home' | 'planner' | 'routes' | 'metro' | 'contribute' | 'about' | 'data' | 'contact' | 'features' | 'rules' | 'privacy' | 'terms' | 'support' | 'admin';

export type ContributionKind = 'add_route' | 'correct_route' | 'add_stop';

export interface DraftStop {
  id: string | null;
  name: string;
  lat: number;
  lng: number;
  zone: string;
  nodeType: NodeType;
  source: 'user' | 'graph' | 'osm' | 'suggested' | 'unresolved';
  confidence: number;
}

export interface VerificationSource {
  title: string;
  url: string;
  snippet: string;
}

export interface EnrichContributionRequest {
  kind: ContributionKind;
  mode: TransportMode;
  routeId?: string | null;
  routeCode?: string;
  routeName?: string;
  corridor?: string;
  ac?: boolean;
  bidirectional?: boolean;
  stopNames: string[];
  areaHint?: string;
  stopLat?: number;
  stopLng?: number;
  notes?: string;
}

export interface EnrichContributionResponse {
  kind: ContributionKind;
  mode: TransportMode;
  routeId: string;
  routeCode: string;
  routeName: string;
  corridor: string;
  zone: string;
  ac: boolean;
  bidirectional: boolean;
  stops: DraftStop[];
  sources: VerificationSource[];
  warnings: string[];
  confidenceScore: number;
  notes: string;
}

export interface CreateContributionRequest {
  kind: ContributionKind;
  mode: TransportMode;
  routeId?: string | null;
  routeCode?: string;
  routeName: string;
  corridor: string;
  zone: string;
  ac: boolean;
  bidirectional: boolean;
  stops: DraftStop[];
  sources: VerificationSource[];
  notes?: string;
}

export interface ContributionRecord {
  id: string;
  kind: ContributionKind;
  mode: TransportMode;
  routeId: string | null;
  routeCode: string;
  routeName: string;
  corridor: string;
  zone: string;
  ac: boolean;
  bidirectional: boolean;
  stops: DraftStop[];
  sources: VerificationSource[];
  notes: string;
  status: 'pending_review' | 'approved' | 'rejected';
  approvals: number;
  rejections: number;
  confirmThreshold: number;
  createdAt: string;
  approvedAt: string | null;
}

export interface VoteContributionResponse {
  contribution: ContributionRecord;
}

export type SearchMissSurface = 'planner' | 'directory' | 'report' | 'api';
export type SearchMissReason = 'no_results' | 'abandoned';

export interface SearchMissRecord {
  normalizedQuery: string;
  sampleQuery: string;
  surface: SearchMissSurface;
  reason: SearchMissReason;
  missCount: number;
  lastSeenAt: string;
}
