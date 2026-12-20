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
  version: string;
}

export type AppPage = 'home' | 'planner' | 'routes' | 'metro' | 'about' | 'data' | 'contact';
