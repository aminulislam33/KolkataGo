import type { LatLng, NetworkEdgeView, NetworkResponse, TransitNode, TransportMode } from '../types/transit';

export interface CatalogRoute {
  routeId: string;
  code: string;
  routeName: string;
  mode: TransportMode;
  corridor: string;
  lineColor: string;
  ac: boolean;
  isBidirectional: boolean;
  hasDisruption: boolean;
  stops: TransitNode[];
  origin: TransitNode;
  destination: TransitNode;
  totalDistanceKm: number;
  totalTimeMin: number;
  segmentCount: number;
  polyline: LatLng[];
}

function extractRouteCode(routeName: string, mode: TransportMode, routeId: string): string {
  if (mode === 'metro') {
    const m = routeName.match(/Metro\s+([A-Za-z]+)\s+Line/i);
    if (m) return m[1];
    return routeName.replace(/^Metro\s*/i, '').trim();
  }
  if (mode === 'rail') {
    return 'RAIL';
  }
  if (mode === 'auto') {
    return 'AUTO';
  }
  // Extract primary bus code from patterns like "AC Bus AC-37C (...)", "Minibus S-101 (...)", "Bus 211/A/1 (...)", "Bus S-156 / S-167 (...)"
  const paren = routeName.match(/^(?:AC\s+Express|AC\s+Bus|Minibus|Mini\s+Bus|Bus|WBTC|Route)\s+([^(]+?)(?:\s+Return)?\s*\(/i);
  if (paren && paren[1]) {
    return paren[1].trim().replace(/\s*\/\s*/g, '/');
  }
  const fallback = routeName.match(/\b([A-Z]{0,3}-?\d+[A-Z]?(?:\/[A-Z0-9]+)*)\b/i);
  if (fallback) return fallback[1].toUpperCase();
  return routeId.slice(0, 6).toUpperCase();
}

function normalizeToken(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Reconstructs an ordered list of stops and combined real polyline from directed edges belonging to one routeId.
 */
function orderRouteStops(
  edges: NetworkEdgeView[],
  nodeMap: Map<string, TransitNode>
): {
  stops: TransitNode[];
  isBidirectional: boolean;
  totalDistanceKm: number;
  totalTimeMin: number;
  polyline: LatLng[];
} {
  const edgePairs = new Set<string>(edges.map((e) => `${e.from}->${e.to}`));
  let reversePairs = 0;
  for (const e of edges) {
    if (edgePairs.has(`${e.to}->${e.from}`)) reversePairs++;
  }
  const isBidirectional = edges.length > 0 && reversePairs / edges.length >= 0.6;

  // Build adjacency for forward traversal (deduplicate parallel edges between same node pair).
  const adj = new Map<string, NetworkEdgeView[]>();
  const inDeg = new Map<string, number>();
  const outDeg = new Map<string, number>();
  const nodeIds = new Set<string>();

  for (const e of edges) {
    nodeIds.add(e.from);
    nodeIds.add(e.to);
    if (!adj.has(e.from)) adj.set(e.from, []);
    adj.get(e.from)!.push(e);
    inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1);
    outDeg.set(e.from, (outDeg.get(e.from) ?? 0) + 1);
  }

  // Prefer true source (inDeg === 0). For bidirectional routes, pick the end node with degree 1 (lowest id tie-break for stability).
  let startId = edges[0].from;
  const zeroIn = [...nodeIds].filter((id) => (inDeg.get(id) ?? 0) === 0);
  if (zeroIn.length > 0) {
    startId = zeroIn[0];
  } else {
    const ends = [...nodeIds].filter((id) => (adj.get(id)?.length ?? 0) === 1);
    if (ends.length > 0) {
      startId = ends[0];
    }
  }

  const orderedEdges: NetworkEdgeView[] = [];
  const visitedNodes = new Set<string>([startId]);
  const visitedEdges = new Set<string>();
  let cur = startId;

  // Greedy walk along unvisited nodes to produce one clean ordered path.
  while (true) {
    const candidates = (adj.get(cur) ?? []).filter(
      (e) => !visitedEdges.has(e.id) && !visitedNodes.has(e.to)
    );
    if (candidates.length === 0) break;
    const next = candidates[0];
    visitedEdges.add(next.id);
    visitedNodes.add(next.to);
    orderedEdges.push(next);
    cur = next.to;
  }

  // If bidirectional missed any tail due to ordering, fallback to appending unvisited stops cleanly.
  const stops: TransitNode[] = [];
  const startNode = nodeMap.get(startId);
  if (startNode) stops.push(startNode);
  let totalDistanceKm = 0;
  let totalTimeMin = 0;
  const polyline: LatLng[] = [];

  for (const e of orderedEdges) {
    const toNode = nodeMap.get(e.to);
    if (toNode) stops.push(toNode);
    totalDistanceKm += e.distanceKm;
    totalTimeMin += e.liveTimeMin;
    if (e.polyline && e.polyline.length > 0) {
      if (polyline.length === 0) {
        polyline.push(...e.polyline);
      } else {
        polyline.push(...e.polyline.slice(1));
      }
    } else {
      const u = nodeMap.get(e.from);
      const v = nodeMap.get(e.to);
      if (u && v) {
        if (polyline.length === 0) polyline.push({ lat: u.lat, lng: u.lng });
        polyline.push({ lat: v.lat, lng: v.lng });
      }
    }
  }

  // Fallback for cyclic/branchy routes where the greedy walk captured < half the nodes.
  if (stops.length < 2) {
    for (const id of nodeIds) {
      const n = nodeMap.get(id);
      if (n && !stops.some((s) => s.id === id)) stops.push(n);
    }
  }

  return {
    stops,
    isBidirectional,
    totalDistanceKm: Math.round(totalDistanceKm * 10) / 10,
    totalTimeMin: Math.round(totalTimeMin),
    polyline,
  };
}

export function buildRouteCatalog(network: NetworkResponse | null): CatalogRoute[] {
  if (!network) return [];
  const nodeMap = new Map<string, TransitNode>();
  for (const n of network.nodes) nodeMap.set(n.id, n);

  const grouped = new Map<string, NetworkEdgeView[]>();
  for (const e of network.edges) {
    if (e.mode === 'walk' || e.routeId === 'walk_transfer') continue;
    if (!grouped.has(e.routeId)) grouped.set(e.routeId, []);
    grouped.get(e.routeId)!.push(e);
  }

  const catalog: CatalogRoute[] = [];
  for (const [routeId, edges] of grouped.entries()) {
    const sample = edges[0];
    const ordered = orderRouteStops(edges, nodeMap);
    if (ordered.stops.length < 2) continue;

    const hasDisruption = edges.some((e) => e.status !== 'active');
    const ac = edges.some((e) => e.ac);

    catalog.push({
      routeId,
      code: extractRouteCode(sample.routeName, sample.mode, routeId),
      routeName: sample.routeName,
      mode: sample.mode,
      corridor: sample.corridor || sample.routeName,
      lineColor: sample.lineColor || '#004B8D',
      ac,
      isBidirectional: ordered.isBidirectional,
      hasDisruption,
      stops: ordered.stops,
      origin: ordered.stops[0],
      destination: ordered.stops[ordered.stops.length - 1],
      totalDistanceKm: ordered.totalDistanceKm,
      totalTimeMin: ordered.totalTimeMin,
      segmentCount: ordered.stops.length - 1,
      polyline: ordered.polyline,
    });
  }

  // Sort metro lines in standard order, then buses alphanumerically by code.
  const modeOrder: Record<TransportMode, number> = {
    metro: 0,
    rail: 1,
    bus: 2,
    auto: 3,
    walk: 4,
  };
  catalog.sort((a, b) => {
    if (modeOrder[a.mode] !== modeOrder[b.mode]) return modeOrder[a.mode] - modeOrder[b.mode];
    return a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: 'base' });
  });

  return catalog;
}

const MAX_CO_LOCATED_KM = 0.5;

/**
 * Builds a 1-hop map of co-located stops connected by short walking transfer edges
 * (e.g. Rabindra Sadan Metro <-> Exide More, Howrah Junction <-> Howrah Bus Terminus).
 */
export function buildCoLocatedNodeMap(network: NetworkResponse | null): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  if (!network) return map;
  for (const e of network.edges) {
    if (e.mode !== 'walk' && e.routeId !== 'walk_transfer') continue;
    if (e.distanceKm > MAX_CO_LOCATED_KM) continue;
    if (!map.has(e.from)) map.set(e.from, new Set());
    if (!map.has(e.to)) map.set(e.to, new Set());
    map.get(e.from)!.add(e.to);
    map.get(e.to)!.add(e.from);
  }
  return map;
}

/**
 * Resolves a stop query to the matching node IDs plus their directly co-located interchange IDs.
 * Only expands on name/alias matches so broad zone queries don't spill across neighboring zones.
 */
export function resolveMatchingNodeIds(
  network: NetworkResponse | null,
  query: string,
  coLocatedMap: Map<string, Set<string>>
): Set<string> {
  const ids = new Set<string>();
  const q = query.trim().toLowerCase();
  if (!network || !q) return ids;
  for (const n of network.nodes) {
    const hits =
      n.name.toLowerCase().includes(q) || n.aliases.some((a) => a.toLowerCase().includes(q));
    if (!hits) continue;
    ids.add(n.id);
    const neighbors = coLocatedMap.get(n.id);
    if (neighbors) {
      for (const id of neighbors) ids.add(id);
    }
  }
  return ids;
}

export function findStopMatchIndices(
  route: CatalogRoute,
  fromQuery: string,
  toQuery: string,
  expandedIds?: { fromIds: Set<string>; toIds: Set<string> }
): { fromIdx: number; toIdx: number; valid: boolean } {
  const fq = fromQuery.trim().toLowerCase();
  const tq = toQuery.trim().toLowerCase();
  if (!fq && !tq) return { fromIdx: -1, toIdx: -1, valid: true };

  const matchNode = (n: TransitNode, q: string, extraIds?: Set<string>) =>
    (extraIds !== undefined && extraIds.has(n.id)) ||
    n.name.toLowerCase().includes(q) ||
    n.zone.toLowerCase().includes(q) ||
    n.aliases.some((a) => a.toLowerCase().includes(q));

  const fromMatches = fq
    ? route.stops.map((s, i) => (matchNode(s, fq, expandedIds?.fromIds) ? i : -1)).filter((i) => i >= 0)
    : [];
  const toMatches = tq
    ? route.stops.map((s, i) => (matchNode(s, tq, expandedIds?.toIds) ? i : -1)).filter((i) => i >= 0)
    : [];

  if (fq && !tq) {
    return { fromIdx: fromMatches[0] ?? -1, toIdx: -1, valid: fromMatches.length > 0 };
  }
  if (!fq && tq) {
    return { fromIdx: -1, toIdx: toMatches[0] ?? -1, valid: toMatches.length > 0 };
  }
  if (fromMatches.length === 0 || toMatches.length === 0) {
    return { fromIdx: -1, toIdx: -1, valid: false };
  }

  for (const fi of fromMatches) {
    for (const ti of toMatches) {
      if (fi === ti) continue;
      if (route.isBidirectional || fi < ti) {
        return { fromIdx: fi, toIdx: ti, valid: true };
      }
    }
  }
  return { fromIdx: -1, toIdx: -1, valid: false };
}

export function scoreRouteSearch(route: CatalogRoute, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const qNorm = normalizeToken(q);
  const codeLower = route.code.toLowerCase();
  const codeNorm = normalizeToken(route.code);

  // Exact or prefix match on route code gets highest rank.
  if (codeLower === q || codeNorm === qNorm) return 100;
  if (codeLower.includes(q) || (qNorm.length > 0 && codeNorm.includes(qNorm))) return 80;
  if (route.routeName.toLowerCase().includes(q)) return 60;
  if (route.corridor.toLowerCase().includes(q)) return 50;
  if (route.stops.some((s) => s.name.toLowerCase().includes(q) || s.aliases.some((a) => a.toLowerCase().includes(q)))) {
    return 35;
  }
  return 0;
}

/**
 * Computes which stops are interchange hubs shared by multiple Metro lines.
 */
export function getMetroInterchanges(metroRoutes: CatalogRoute[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const line of metroRoutes) {
    for (const s of line.stops) {
      const list = map.get(s.name.toLowerCase()) ?? [];
      if (!list.includes(line.code)) list.push(line.code);
      map.set(s.name.toLowerCase(), list);
    }
  }
  // Also link Esplanade (Green/Blue) & Howrah if IDs differ slightly
  return map;
}
