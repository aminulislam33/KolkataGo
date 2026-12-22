import type { NodeType, ReportIssueType, TransportMode } from '../types/transit';

export const MODE_META: Record<
  TransportMode,
  { label: string; short: string; color: string; bg: string; text: string }
> = {
  metro: { label: 'Metro', short: 'Metro', color: '#0061B5', bg: 'bg-blue-50', text: 'text-blue-700' },
  rail: { label: 'Suburban Rail', short: 'Rail', color: '#4F46E5', bg: 'bg-indigo-50', text: 'text-indigo-700' },
  bus: { label: 'Bus', short: 'Bus', color: '#D97706', bg: 'bg-amber-50', text: 'text-amber-700' },
  auto: { label: 'Auto', short: 'Auto', color: '#0D9488', bg: 'bg-teal-50', text: 'text-teal-700' },
  walk: { label: 'Walk', short: 'Walk', color: '#64748B', bg: 'bg-slate-100', text: 'text-slate-600' },
};

export const NODE_TYPE_LABEL: Record<NodeType, string> = {
  metro: 'Metro Station',
  rail: 'Railway Station',
  bus_stop: 'Bus Stop',
  auto_stand: 'Auto Stand',
  hub: 'Transit Hub',
};

export const ISSUE_META: Record<
  ReportIssueType,
  { label: string; color: string; bg: string; ring: string; desc: string }
> = {
  congestion: {
    label: 'Heavy Congestion',
    color: 'text-amber-700',
    bg: 'bg-amber-50',
    ring: 'border-amber-200',
    desc: 'Slow crawl / bottleneck (expires in 45m)',
  },
  waterlogging: {
    label: 'Waterlogging',
    color: 'text-sky-700',
    bg: 'bg-sky-50',
    ring: 'border-sky-200',
    desc: 'Flooded stretch affecting road transit (2h)',
  },
  roadblock: {
    label: 'Roadblock',
    color: 'text-rose-700',
    bg: 'bg-rose-50',
    ring: 'border-rose-200',
    desc: 'Blocked carriageway / barricades (2h)',
  },
  diversion: {
    label: 'Route Diversion',
    color: 'text-violet-700',
    bg: 'bg-violet-50',
    ring: 'border-violet-200',
    desc: 'Buses or autos diverted off route (90m)',
  },
  service_suspended: {
    label: 'Service Suspended',
    color: 'text-red-700',
    bg: 'bg-red-50',
    ring: 'border-red-200',
    desc: 'Line/bus route not operating (3h)',
  },
};

export function formatDuration(mins: number): string {
  const rounded = Math.max(1, Math.round(mins));
  if (rounded < 60) return `${rounded} min`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

export function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}

export function formatFare(inr: number): string {
  if (inr <= 0) return 'Free';
  return `₹${Math.round(inr)}`;
}

export function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.max(0, Math.round(diffMs / 60000));
  if (min < 1) return 'Just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  return `${hr}h ago`;
}

export function timeRemaining(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  const min = Math.max(0, Math.round(diffMs / 60000));
  if (min <= 0) return 'expiring';
  if (min < 60) return `${min}m left`;
  const hr = Math.floor(min / 60);
  const rem = min % 60;
  return rem === 0 ? `${hr}h left` : `${hr}h ${rem}m left`;
}

/** Leaflet renders tooltip strings as HTML, so user-supplied text must be escaped first. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Returns the link only if it is http(s); blocks `javascript:` and similar schemes. */
export function safeWebUrl(url: string): string | undefined {
  return /^https?:\/\//i.test(url.trim()) ? url : undefined;
}
