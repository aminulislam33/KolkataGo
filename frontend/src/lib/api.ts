import type {
  ConditionsResponse,
  ContributionRecord,
  CreateContributionRequest,
  CreateReportRequest,
  CreateReportResponse,
  EnrichContributionRequest,
  EnrichContributionResponse,
  NetworkResponse,
  RailTrainsResponse,
  RouteRequest,
  RouteResponse,
  SiteStats,
  TrafficScenario,
  TransitNode,
  TransitReport,
  VoteContributionResponse,
} from '../types/transit';

const API_BASE = import.meta.env.VITE_API_BASE || '/api';

function getDeviceId(): string {
  const key = 'kolkata_go_device_id';
  try {
    let id = localStorage.getItem(key);
    if (!id || id.length < 8) {
      id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `kg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return 'anon_browser';
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${url}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Id': getDeviceId(),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getStats: () => requestJson<SiteStats>('/stats'),
  recordVisit: () => requestJson<SiteStats>('/stats/visit', { method: 'POST' }),
  getNetwork: () => requestJson<NetworkResponse>('/network'),
  searchNodes: (q: string, limit = 10) =>
    requestJson<TransitNode[]>(`/nodes/search?q=${encodeURIComponent(q)}&limit=${limit}`),
  computeRoutes: (payload: RouteRequest) =>
    requestJson<RouteResponse>('/route', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getRailTrains: (params: { from: string; to: string; day?: number; after?: string; limit?: number }) => {
    const qs = new URLSearchParams({ from: params.from, to: params.to });
    if (params.day !== undefined) qs.set('day', String(params.day));
    if (params.after) qs.set('after', params.after);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    return requestJson<RailTrainsResponse>(`/rail/trains?${qs.toString()}`);
  },
  getConditions: () => requestJson<ConditionsResponse>('/conditions'),
  setScenario: (scenario: TrafficScenario) =>
    requestJson<ConditionsResponse>('/conditions/scenario', {
      method: 'POST',
      body: JSON.stringify({ scenario }),
    }),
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
  subscribeEvents: (onEvent: (evt: { eventType: string; scenario: TrafficScenario; activeReportsCount: number }) => void) => {
    const es = new EventSource(`${API_BASE}/events`);
    es.onmessage = (msg) => {
      if (!msg.data || msg.data === 'ping') return;
      try {
        const parsed = JSON.parse(msg.data);
        onEvent(parsed);
      } catch {
        // ignore keep-alive frames
      }
    };
    return () => es.close();
  },
};
