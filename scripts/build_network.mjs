import fs from 'node:fs';
import path from 'node:path';
import { applyKnownFares } from './known_fares.mjs';

/**
 * Enriches the curated Kolkata multi-modal transit graph with REAL geometry
 * and coordinates from:
 *   1. OpenStreetMap Overpass snapshots (data/raw/osm_stations.json & osm_metro.json)
 *      -> exact Metro & Suburban Rail station coordinates + real curved Metro tracks
 *   2. OSRM public router (router.project-osrm.org), cached in data/raw/osrm_cache.json
 *      -> real Kolkata street-hugging polylines + exact road distances for Bus & Auto
 *
 * Outputs validated data/kolkata_network.json preserving 100% connectivity.
 */

const R_EARTH_KM = 6371.0088;
const RAW_DIR = path.resolve(process.cwd(), 'data', 'raw');
const NETWORK_PATH = path.resolve(process.cwd(), 'data', 'kolkata_network.json');
const OSRM_CACHE_PATH = path.join(RAW_DIR, 'osrm_cache.json');
const OSRM_WALK_CACHE_PATH = path.join(RAW_DIR, 'osrm_walk_cache.json');

function toRad(d) {
  return (d * Math.PI) / 180;
}

function haversineKm(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R_EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function polylineLengthKm(pts) {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    sum += haversineKm(pts[i - 1], pts[i]);
  }
  return sum;
}

function round(n, digits = 2) {
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

function simplifyPolyline(pts, maxPts = 28) {
  if (!pts || pts.length <= maxPts) return pts;
  const step = (pts.length - 1) / (maxPts - 1);
  const out = [];
  for (let i = 0; i < maxPts; i++) {
    const p = pts[Math.round(i * step)];
    out.push({ lat: round(p.lat, 5), lng: round(p.lng, 5) });
  }
  return out;
}

function normName(s) {
  return (s || '')
    .toLowerCase()
    .replace(/\b(metro|station|railway|junction|jn|road|rd|street|st|halt|circular|line)\b/g, '')
    .replace(/dakshineshwar/g, 'dakshineswar')
    .replace(/shobhabazar|sovabazar/g, 'shobhabazar')
    .replace(/mahanayak uttam kumar/g, 'tollygunge')
    .replace(/hemanta mukhopadhyay/g, 'ruby')
    .replace(/jai hind/g, 'airport')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Stitches unordered OSM way segments from a route relation into one continuous
 * ordered coordinate polyline.
 */
function stitchWays(ways) {
  const segs = ways
    .map((w) => (w.geometry || []).map((p) => ({ lat: p.lat, lng: p.lon })))
    .filter((s) => s.length >= 2);
  if (segs.length === 0) return [];

  // Build ordered chain starting with the longest segment.
  segs.sort((a, b) => b.length - a.length);
  const chain = [...segs.shift()];

  while (segs.length > 0) {
    const head = chain[0];
    const tail = chain[chain.length - 1];
    let bestIdx = -1;
    let bestAction = ''; // 'append' | 'append_rev' | 'prepend' | 'prepend_rev'
    let bestDist = Infinity;

    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const sStart = s[0];
      const sEnd = s[s.length - 1];
      const candidates = [
        [haversineKm(tail, sStart), 'append'],
        [haversineKm(tail, sEnd), 'append_rev'],
        [haversineKm(head, sEnd), 'prepend'],
        [haversineKm(head, sStart), 'prepend_rev'],
      ];
      for (const [d, act] of candidates) {
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
          bestAction = act;
        }
      }
    }

    if (bestIdx === -1 || bestDist > 1.2) break;
    const next = segs.splice(bestIdx, 1)[0];
    if (bestAction === 'append') {
      chain.push(...next.slice(1));
    } else if (bestAction === 'append_rev') {
      next.reverse();
      chain.push(...next.slice(1));
    } else if (bestAction === 'prepend') {
      chain.unshift(...next.slice(0, -1));
    } else {
      next.reverse();
      chain.unshift(...next.slice(0, -1));
    }
  }
  return chain;
}

function nearestIndex(poly, pt) {
  let bestI = 0;
  let bestD = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const d = haversineKm(poly[i], pt);
    if (d < bestD) {
      bestD = d;
      bestI = i;
    }
  }
  return { idx: bestI, distKm: bestD };
}

function sliceAlongLine(chain, a, b) {
  if (chain.length < 2) return null;
  const na = nearestIndex(chain, a);
  const nb = nearestIndex(chain, b);
  if (na.distKm > 0.7 || nb.distKm > 0.7) return null;
  if (na.idx === nb.idx) return null;

  let slice;
  if (na.idx < nb.idx) {
    slice = chain.slice(na.idx, nb.idx + 1);
  } else {
    slice = chain.slice(nb.idx, na.idx + 1).reverse();
  }
  slice[0] = { lat: a.lat, lng: a.lng };
  slice[slice.length - 1] = { lat: b.lat, lng: b.lng };
  return simplifyPolyline(slice, 26);
}

async function fetchOsrmRoad(a, b, cache) {
  const key = `${round(a.lat, 5)},${round(a.lng, 5)}__${round(b.lat, 5)},${round(b.lng, 5)}`;
  const revKey = `${round(b.lat, 5)},${round(b.lng, 5)}__${round(a.lat, 5)},${round(a.lng, 5)}`;
  if (cache[key]) return cache[key];
  if (cache[revKey]) {
    const r = cache[revKey];
    return {
      distKm: r.distKm,
      polyline: [...r.polyline].reverse(),
    };
  }

  const url = `https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'KolkataGoTransitBuilder/1.0' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const route = json.routes?.[0];
    if (!route?.geometry?.coordinates?.length) return null;
    const rawPts = route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
    const result = {
      distKm: round(route.distance / 1000, 2),
      polyline: simplifyPolyline(rawPts, 24),
    };
    cache[key] = result;
    return result;
  } catch {
    return null;
  }
}

async function fetchOsrmWalk(a, b, cache) {
  const key = `${round(a.lat, 5)},${round(a.lng, 5)}__${round(b.lat, 5)},${round(b.lng, 5)}`;
  const revKey = `${round(b.lat, 5)},${round(b.lng, 5)}__${round(a.lat, 5)},${round(a.lng, 5)}`;
  if (cache[key]) return cache[key];
  if (cache[revKey]) {
    const r = cache[revKey];
    return {
      distKm: r.distKm,
      polyline: [...r.polyline].reverse(),
    };
  }

  const url = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'KolkataGoTransitBuilder/1.0 (https://github.com/aminulislam33/KolkataGo)' },
      signal: AbortSignal.timeout(6_000),
    });
    if (res.ok) {
      const json = await res.json();
      const route = json.routes?.[0];
      if (route?.geometry?.coordinates?.length) {
        const rawPts = route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
        const result = {
          distKm: round(route.distance / 1000, 2),
          polyline: simplifyPolyline(rawPts, 28),
          source: 'osrm-foot',
        };
        cache[key] = result;
        return result;
      }
    }
  } catch {
    // Fall through to gentle retry below
  }

  // Single polite retry after brief backoff
  await new Promise((r) => setTimeout(r, 350));
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'KolkataGoTransitBuilder/1.0 (https://github.com/aminulislam33/KolkataGo)' },
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const route = json.routes?.[0];
    if (!route?.geometry?.coordinates?.length) return null;
    const rawPts = route.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }));
    const result = {
      distKm: round(route.distance / 1000, 2),
      polyline: simplifyPolyline(rawPts, 28),
      source: 'osrm-foot',
    };
    cache[key] = result;
    return result;
  } catch {
    return null;
  }
}

async function runPool(items, concurrency, fn) {
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const cur = idx++;
      await fn(items[cur], cur);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
}

async function main() {
  // Always start from the clean generator output if needed, then enrich.
  if (!fs.existsSync(NETWORK_PATH)) {
    throw new Error('Missing data/kolkata_network.json. Run scripts/generate_graph.mjs first.');
  }
  const network = JSON.parse(fs.readFileSync(NETWORK_PATH, 'utf8'));
  const osmStations = JSON.parse(fs.readFileSync(path.join(RAW_DIR, 'osm_stations.json'), 'utf8')).elements || [];
  const osmMetroRels = JSON.parse(fs.readFileSync(path.join(RAW_DIR, 'osm_metro.json'), 'utf8')).elements || [];

  // 0. Merge curated / user-submitted routes (data/raw/custom_routes.json) idempotently.
  const customRoutesPath = path.join(RAW_DIR, 'custom_routes.json');
  if (fs.existsSync(customRoutesPath)) {
    const custom = JSON.parse(fs.readFileSync(customRoutesPath, 'utf8'));
    const existingNodeIds = new Set(network.nodes.map((n) => n.id));
    let addedNodes = 0;
    for (const n of custom.nodes || []) {
      if (!existingNodeIds.has(n.id)) {
        network.nodes.push(n);
        existingNodeIds.add(n.id);
        addedNodes++;
      }
    }
    const customRouteIds = new Set();
    for (const r of custom.routes || []) {
      customRouteIds.add(r.routeId);
      for (const oldId of r.replacesRouteIds || []) customRouteIds.add(oldId);
    }
    // Remove previous copies of custom routes/transfers so rebuilds are idempotent.
    network.edges = network.edges.filter(
      (e) => !customRouteIds.has(e.routeId) && !String(e.id).startsWith('e_custom_')
    );
    const tmpNodeMap = new Map(network.nodes.map((n) => [n.id, n]));
    let cSeq = 1;
    let addedEdges = 0;
    for (const route of custom.routes || []) {
      for (let i = 0; i < route.stops.length - 1; i++) {
        const fromId = route.stops[i];
        const toId = route.stops[i + 1];
        const u = tmpNodeMap.get(fromId);
        const v = tmpNodeMap.get(toId);
        if (!u || !v) continue;
        const distKm = round(Math.max(0.1, haversineKm(u, v) * 1.25), 2);
        const speed = route.mode === 'auto' ? 18 : route.ac ? 20 : 16;
        const baseTimeMin = round(Math.max(1.5, (distKm / speed) * 60 + 0.8), 1);
        const pushEdge = (a, b) => {
          network.edges.push({
            id: `e_custom_${cSeq++}`,
            from: a,
            to: b,
            mode: route.mode,
            routeId: route.routeId,
            routeName: route.routeName,
            lineColor: route.lineColor || '#E11D48',
            baseTimeMin,
            distanceKm: distKm,
            fareInr: route.fareInr ?? 1.4,
            boardingFareInr: route.boardingFareInr ?? 10,
            ac: Boolean(route.ac),
            luggageFriendly: Boolean(route.luggageFriendly),
            frequencyMin: route.frequencyMin ?? 8,
            reliabilityScore: route.reliabilityScore ?? 0.68,
            corridor: route.corridor || route.routeName,
            polyline: null,
          });
          addedEdges++;
        };
        pushEdge(fromId, toId);
        if (route.bidirectional) pushEdge(toId, fromId);
      }
    }
    for (const [a, b] of custom.transfers || []) {
      const u = tmpNodeMap.get(a);
      const v = tmpNodeMap.get(b);
      if (!u || !v) continue;
      const distKm = round(Math.max(0.05, haversineKm(u, v) * 1.2), 2);
      const walkMin = round(Math.max(1.0, (distKm / 4.2) * 60), 1);
      for (const [f, t] of [[a, b], [b, a]]) {
        network.edges.push({
          id: `e_custom_${cSeq++}`,
          from: f,
          to: t,
          mode: 'walk',
          routeId: 'walk_transfer',
          routeName: 'Walking Transfer',
          lineColor: '#64748B',
          baseTimeMin: walkMin,
          distanceKm: distKm,
          fareInr: 0,
          boardingFareInr: 0,
          ac: false,
          luggageFriendly: distKm < 0.45,
          frequencyMin: 0,
          reliabilityScore: 0.99,
          corridor: 'Pedestrian Link',
          polyline: null,
        });
        addedEdges++;
      }
    }
    console.log(`Merged custom_routes.json -> +${addedNodes} nodes, +${addedEdges} edges`);
  }

  // 1. Snap Metro & Suburban Rail node coordinates to EXACT real OSM coordinates.
  let snappedMetro = 0;
  let snappedRail = 0;
  const osmSubway = osmStations.filter((s) => s.tags?.station === 'subway');
  const osmRail = osmStations.filter((s) => s.tags?.station !== 'subway');

  for (const node of network.nodes) {
    if (node.type !== 'metro' && node.type !== 'rail') continue;
    const pool = node.type === 'metro' ? osmSubway : osmRail;
    const targetNorm = normName(node.name);
    let best = null;
    let bestScore = Infinity;

    for (const s of pool) {
      const sName = s.tags?.name || '';
      const d = haversineKm({ lat: node.lat, lng: node.lng }, { lat: s.lat, lng: s.lon });
      if (d > 1.2) continue;
      const sn = normName(sName);
      const nameMatch =
        sn === targetNorm ||
        (sn.length >= 4 && targetNorm.includes(sn)) ||
        (targetNorm.length >= 4 && sn.includes(targetNorm));
      const score = nameMatch ? d * 0.2 : d;
      if (score < bestScore && (nameMatch || d < 0.45)) {
        bestScore = score;
        best = s;
      }
    }

    if (best) {
      node.lat = round(best.lat, 6);
      node.lng = round(best.lon, 6);
      if (node.type === 'metro') snappedMetro++;
      else snappedRail++;
    }
  }
  console.log(`Snapped to exact OSM coordinates -> Metro: ${snappedMetro}, Rail: ${snappedRail}`);

  // 2. Build stitched curved track polylines per Metro line from real OSM relations.
  const metroChains = {};
  const lineKeyMap = [
    ['metro_blue', (r) => (r.tags?.ref || r.tags?.name || '').toLowerCase().includes('blue')],
    ['metro_green', (r) => (r.tags?.ref || r.tags?.name || '').toLowerCase().includes('green')],
    ['metro_orange', (r) => (r.tags?.ref || r.tags?.name || '').toLowerCase().includes('orange')],
    ['metro_purple', (r) => (r.tags?.ref || r.tags?.name || '').toLowerCase().includes('purple')],
    ['metro_yellow', (r) => (r.tags?.ref || r.tags?.name || '').toLowerCase().includes('yellow')],
  ];
  for (const [routeId, matcher] of lineKeyMap) {
    const matching = osmMetroRels.filter(matcher);
    let bestChain = [];
    for (const rel of matching) {
      const ways = (rel.members || []).filter((m) => m.type === 'way' && m.geometry?.length);
      const chain = stitchWays(ways);
      if (chain.length > bestChain.length) bestChain = chain;
    }
    metroChains[routeId] = bestChain;
    console.log(`OSM track chain [${routeId}]: ${bestChain.length} vertices (${round(polylineLengthKm(bestChain), 2)} km)`);
  }

  const nodeById = new Map(network.nodes.map((n) => [n.id, n]));
  let metroCurved = 0;
  for (const edge of network.edges) {
    if (edge.mode !== 'metro') continue;
    const chain = metroChains[edge.routeId];
    const u = nodeById.get(edge.from);
    const v = nodeById.get(edge.to);
    if (!chain || !u || !v) continue;
    const sliced = sliceAlongLine(chain, u, v);
    if (sliced && sliced.length >= 2) {
      edge.polyline = sliced;
      const dist = polylineLengthKm(sliced);
      if (dist > 0.2 && dist < 8) {
        edge.distanceKm = round(dist, 2);
        edge.baseTimeMin = round(Math.max(1.5, (edge.distanceKm / 34) * 60 + 0.6), 1);
      }
      metroCurved++;
    }
  }
  console.log(`Applied real OSM curved track geometry to ${metroCurved} Metro edges`);

  // 3. Snap unique Bus & Auto edges to REAL Kolkata roads via OSRM (cached!).
  let osrmCache = {};
  if (fs.existsSync(OSRM_CACHE_PATH)) {
    try {
      osrmCache = JSON.parse(fs.readFileSync(OSRM_CACHE_PATH, 'utf8'));
    } catch {
      osrmCache = {};
    }
  }

  const uniqueRoadPairs = new Map();
  for (const edge of network.edges) {
    if (edge.mode !== 'bus' && edge.mode !== 'auto') continue;
    const pairKey = [edge.from, edge.to].sort().join('__');
    if (!uniqueRoadPairs.has(pairKey)) {
      uniqueRoadPairs.set(pairKey, [edge.from, edge.to]);
    }
  }

  console.log(`Snapping ${uniqueRoadPairs.size} unique Bus/Auto road pairs via OSRM (cache size: ${Object.keys(osrmCache).length})...`);
  const pairsList = [...uniqueRoadPairs.entries()];
  let fetchedOk = 0;
  let fetchedFail = 0;

  await runPool(pairsList, 4, async ([, [fromId, toId]]) => {
    const u = nodeById.get(fromId);
    const v = nodeById.get(toId);
    if (!u || !v) return;
    const res = await fetchOsrmRoad(u, v, osrmCache);
    if (res) fetchedOk++;
    else fetchedFail++;
  });

  fs.writeFileSync(OSRM_CACHE_PATH, JSON.stringify(osrmCache));
  console.log(`OSRM road snapping complete -> ok: ${fetchedOk}, fallback: ${fetchedFail}`);

  let roadCurved = 0;
  for (const edge of network.edges) {
    if (edge.mode !== 'bus' && edge.mode !== 'auto') continue;
    const u = nodeById.get(edge.from);
    const v = nodeById.get(edge.to);
    if (!u || !v) continue;
    const key = `${round(u.lat, 5)},${round(u.lng, 5)}__${round(v.lat, 5)},${round(v.lng, 5)}`;
    const revKey = `${round(v.lat, 5)},${round(v.lng, 5)}__${round(u.lat, 5)},${round(u.lng, 5)}`;
    const hit = osrmCache[key] || (osrmCache[revKey] ? { distKm: osrmCache[revKey].distKm, polyline: [...osrmCache[revKey].polyline].reverse() } : null);
    if (hit && hit.polyline?.length >= 2) {
      edge.polyline = hit.polyline;
      // Keep distance sane (avoid extreme U-turn artifacts > 2.6x straight-line).
      const straight = Math.max(0.1, haversineKm(u, v));
      if (hit.distKm <= straight * 2.6 && hit.distKm >= straight * 0.9) {
        edge.distanceKm = hit.distKm;
        const speed = edge.mode === 'auto' ? 18 : edge.ac ? 20 : 16;
        const dwell = edge.mode === 'auto' ? 0.3 : 0.9;
        edge.baseTimeMin = round(Math.max(1.5, (edge.distanceKm / speed) * 60 + dwell), 1);
      }
      roadCurved++;
    }
  }
  console.log(`Applied real OSRM street polylines to ${roadCurved} Bus/Auto edges`);

  // 4. Snap pedestrian transfer edges to REAL Kolkata footpaths/streets via OSRM foot (cached!).
  let walkCache = {};
  if (fs.existsSync(OSRM_WALK_CACHE_PATH)) {
    try {
      walkCache = JSON.parse(fs.readFileSync(OSRM_WALK_CACHE_PATH, 'utf8'));
    } catch {
      walkCache = {};
    }
  }

  const uniqueWalkPairs = new Map();
  for (const edge of network.edges) {
    if (edge.mode !== 'walk') continue;
    const pairKey = [edge.from, edge.to].sort().join('||');
    if (!uniqueWalkPairs.has(pairKey)) {
      const [a, b] = pairKey.split('||');
      uniqueWalkPairs.set(pairKey, { a, b });
    }
  }

  console.log(`Snapping ${uniqueWalkPairs.size} unique walking transfer pairs via OSRM foot (cache size: ${Object.keys(walkCache).length})...`);
  let walkOk = 0;
  let walkFail = 0;
  let walkProcessed = 0;
  const walkList = [...uniqueWalkPairs.values()];
  for (const { a, b } of walkList) {
    const u = nodeById.get(a);
    const v = nodeById.get(b);
    walkProcessed++;
    if (!u || !v) continue;
    const key = `${round(u.lat, 5)},${round(u.lng, 5)}__${round(v.lat, 5)},${round(v.lng, 5)}`;
    const revKey = `${round(v.lat, 5)},${round(v.lng, 5)}__${round(u.lat, 5)},${round(u.lng, 5)}`;
    const alreadyCached = Boolean(walkCache[key] || walkCache[revKey]);
    const res = await fetchOsrmWalk(u, v, walkCache);
    if (res) walkOk++;
    else walkFail++;
    if (!alreadyCached) {
      await new Promise((r) => setTimeout(r, 150));
    }
    if (walkProcessed % 40 === 0 || walkProcessed === walkList.length) {
      fs.writeFileSync(OSRM_WALK_CACHE_PATH, JSON.stringify(walkCache));
      console.log(`  walk progress: ${walkProcessed}/${walkList.length} (ok: ${walkOk}, fallback: ${walkFail})`);
    }
  }
  console.log(`OSRM foot snapping complete -> ok: ${walkOk}, fallback: ${walkFail}`);

  let walkCurved = 0;
  for (const edge of network.edges) {
    if (edge.mode !== 'walk') continue;
    const u = nodeById.get(edge.from);
    const v = nodeById.get(edge.to);
    if (!u || !v) continue;
    const straight = Math.max(0.04, haversineKm(u, v));
    let dist = Math.max(0.05, straight * 1.2);
    const key = `${round(u.lat, 5)},${round(u.lng, 5)}__${round(v.lat, 5)},${round(v.lng, 5)}`;
    const revKey = `${round(v.lat, 5)},${round(v.lng, 5)}__${round(u.lat, 5)},${round(u.lng, 5)}`;
    const hit = walkCache[key] || (walkCache[revKey] ? { distKm: walkCache[revKey].distKm, polyline: [...walkCache[revKey].polyline].reverse() } : null);
    if (hit && hit.polyline?.length >= 2) {
      edge.polyline = hit.polyline;
      if (hit.distKm >= straight * 0.85 && hit.distKm <= straight * 3.5) {
        dist = Math.max(0.05, hit.distKm);
      }
      walkCurved++;
    }
    edge.distanceKm = round(dist, 2);
    edge.baseTimeMin = round(Math.max(1.0, (dist / 4.2) * 60), 1);
  }
  console.log(`Applied real OSRM foot polylines to ${walkCurved} walking transfer edges`);

  // 5. Connectivity validation
  const adj = new Map(network.nodes.map((n) => [n.id, []]));
  for (const e of network.edges) adj.get(e.from)?.push(e.to);
  const seen = new Set(['m_blue_esplanade']);
  const q = ['m_blue_esplanade'];
  while (q.length) {
    const cur = q.shift();
    for (const nxt of adj.get(cur) || []) {
      if (!seen.has(nxt)) {
        seen.add(nxt);
        q.push(nxt);
      }
    }
  }
  console.log(`Connectivity check: ${seen.size} / ${network.nodes.length} nodes reachable`);
  if (seen.size !== network.nodes.length) {
    const missing = network.nodes.filter((n) => !seen.has(n.id)).map((n) => n.id);
    throw new Error(`Disconnected nodes detected: ${missing.join(', ')}`);
  }

  let minLat = 22.25;
  let maxLat = 22.80;
  let minLng = 87.94;
  let maxLng = 88.65;
  for (const n of network.nodes) {
    if (n.lat - 0.02 < minLat) minLat = n.lat - 0.02;
    if (n.lat + 0.02 > maxLat) maxLat = n.lat + 0.02;
    if (n.lng - 0.02 < minLng) minLng = n.lng - 0.02;
    if (n.lng + 0.02 > maxLng) maxLng = n.lng + 0.02;
  }
  network.bounds = {
    minLat: round(minLat, 4),
    maxLat: round(maxLat, 4),
    minLng: round(minLng, 4),
    maxLng: round(maxLng, 4),
  };
  network.version = '1.1.0-osm-osrm';
  network.generatedAt = new Date().toISOString();
  if (fs.existsSync(customRoutesPath)) {
    applyKnownFares(network, JSON.parse(fs.readFileSync(customRoutesPath, 'utf8')).routes || []);
  }
  fs.writeFileSync(NETWORK_PATH, JSON.stringify(network));
  console.log(`Saved enriched real-geometry graph -> ${NETWORK_PATH}`);
}

main().catch((err) => {
  console.error('build_network failed:', err);
  process.exit(1);
});
