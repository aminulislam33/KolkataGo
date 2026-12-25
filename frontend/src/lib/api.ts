import type {
  ConditionsResponse,
  ContributionRecord,
  CreateContributionRequest,
  CreateReportRequest,
  CreateReportResponse,
  EnrichContributionRequest,
  EnrichContributionResponse,
  NetworkLiveResponse,
  NetworkResponse,
  RailTrainsResponse,
  RouteRequest,
  RouteResponse,
  SearchMissReason,
  SearchMissRecord,
  SearchMissSurface,
  SiteStats,
  TrafficScenario,
  TransitNode,
  TransitReport,
  VoteContributionResponse,
} from '../types/transit';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE;

/** Keeps the HTTP status, so callers can tell a rejected token from other failures. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

/** What to tell the visitor. Browser errors such as "Failed to fetch" mean nothing to them. */
export function friendlyError(err: unknown): string {
  if (err instanceof ApiError && err.message.length <= 200 && !err.message.includes('<')) {
    return err.message;
  }
  if (err instanceof ApiError) return 'The server had a problem. Please try again in a moment.';
  return 'Could not reach the server. Check your connection and try again.';
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const hasBody = init?.body !== undefined && init?.body !== null;
  const res = await fetch(`${API_BASE}${url}`, {
    ...init,
    headers: {
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ApiError(text || `Request failed (${res.status})`, res.status);
  }
  return res.json() as Promise<T>;
}

let lastNetworkDigest: string | null = null;

/**
 * The full network, or null if it is the same as last time. Phones reconnect whenever the app is
 * reopened, and reading this large answer again would freeze them for a moment. The comparison
 * runs outside the main thread.
 */
async function getNetworkIfChanged(): Promise<NetworkResponse | null> {
  const res = await fetch(`${API_BASE}/network`);
  if (!res.ok) throw new ApiError(`Request failed (${res.status})`, res.status);
  const body = await res.arrayBuffer();
  // Missing on pages opened over plain http, which then always read the answer.
  const hash = await globalThis.crypto?.subtle?.digest('SHA-256', body);
  const digest = hash ? new Uint8Array(hash).join() : null;
  if (digest && digest === lastNetworkDigest) return null;
  const network = JSON.parse(new TextDecoder().decode(body)) as NetworkResponse;
  lastNetworkDigest = digest;
  return network;
}

function scenarioQuery(scenario?: TrafficScenario): string {
  return scenario ? `?scenario=${scenario}` : '';
}

function adminHeaders(token: string) {
  return { Authorization: `Bearer ${token}` };
}

export const api = {
  getStats: () => requestJson<SiteStats>('/stats'),
  recordVisit: () => requestJson<SiteStats>('/stats/visit', { method: 'POST' }),
  getNetworkIfChanged,
  getNetworkLive: (scenario?: TrafficScenario) =>
    requestJson<NetworkLiveResponse>(`/network/live${scenarioQuery(scenario)}`),
  searchNodes: (q: string, limit = 10) =>
    requestJson<TransitNode[]>(`/nodes/search?q=${encodeURIComponent(q)}&limit=${limit}`),
  recordSearchMiss: (query: string, surface: SearchMissSurface, reason: SearchMissReason) =>
    fetch(`${API_BASE}/search/miss`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, surface, reason }),
      keepalive: true,
    }).catch(() => undefined),
  listSearchMisses: (token: string, limit = 50) =>
    requestJson<SearchMissRecord[]>(`/admin/search-misses?limit=${limit}`, {
      headers: adminHeaders(token),
    }),
  computeRoutes: (payload: RouteRequest, signal?: AbortSignal) =>
    requestJson<RouteResponse>('/route', {
      method: 'POST',
      body: JSON.stringify(payload),
      signal,
    }),
  getRailTrains: (params: { from: string; to: string; day?: number; after?: string; limit?: number }) => {
    const qs = new URLSearchParams({ from: params.from, to: params.to });
    if (params.day !== undefined) qs.set('day', String(params.day));
    if (params.after) qs.set('after', params.after);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    return requestJson<RailTrainsResponse>(`/rail/trains?${qs.toString()}`);
  },
  getConditions: (scenario?: TrafficScenario) =>
    requestJson<ConditionsResponse>(`/conditions${scenarioQuery(scenario)}`),
  getReports: () => requestJson<TransitReport[]>('/reports'),
  createReport: (payload: CreateReportRequest) =>
    requestJson<CreateReportResponse>('/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  upvoteReport: (id: string) =>
    requestJson<{ ok: boolean }>(`/reports/${encodeURIComponent(id)}/upvote`, {
      method: 'POST',
    }),
  resolveReport: (id: string) =>
    requestJson<{ ok: boolean }>(`/reports/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
    }),
  enrichContribution: (payload: EnrichContributionRequest) =>
    requestJson<EnrichContributionResponse>('/contributions/enrich', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createContribution: (payload: CreateContributionRequest) =>
    requestJson<ContributionRecord>('/contributions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listContributions: (status?: string) =>
    requestJson<ContributionRecord[]>(
      status ? `/contributions?status=${encodeURIComponent(status)}` : '/contributions'
    ),
  voteContribution: (id: string, vote: 'approve' | 'reject') =>
    requestJson<VoteContributionResponse>(`/contributions/${encodeURIComponent(id)}/vote`, {
      method: 'POST',
      body: JSON.stringify({ vote }),
    }),
  checkAdminToken: (token: string) =>
    requestJson<{ ok: boolean }>('/admin/session', { headers: adminHeaders(token) }),
  decideContribution: (token: string, id: string, decision: 'approve' | 'reject') =>
    requestJson<ContributionRecord>(`/admin/contributions/${encodeURIComponent(id)}/decision`, {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify({ decision }),
    }),
  setDefaultScenario: (token: string, scenario: TrafficScenario) =>
    requestJson<ConditionsResponse>('/conditions/scenario', {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify({ scenario }),
    }),
  /** Reports `reconnected` after a dropped connection, since events may have been missed. */
  subscribeEvents: (onEvent: (eventType: string) => void) => {
    let es: EventSource;
    let retry: number | undefined;
    let opened = false;
    const connect = () => {
      es = new EventSource(`${API_BASE}/events`);
      es.onopen = () => {
        if (opened) onEvent('reconnected');
        opened = true;
      };
      es.onmessage = (msg) => {
        if (!msg.data || msg.data === 'ping') return;
        try {
          onEvent(JSON.parse(msg.data).eventType);
        } catch {
          // ignore keep-alive frames
        }
      };
      es.onerror = () => {
        // The browser reconnects after a dropped connection, but gives up on an error page.
        if (es.readyState === EventSource.CLOSED) retry = window.setTimeout(connect, 5000);
      };
    };
    connect();
    return () => {
      window.clearTimeout(retry);
      es.close();
    };
  },
};
