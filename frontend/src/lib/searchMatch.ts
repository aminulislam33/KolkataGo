import type { TransitNode } from '../types/transit';

const EARTH_RADIUS_KM = 6371.0088;

/**
 * Normalizes text for stop matching: lowercases, replaces punctuation/separators with spaces,
 * and collapses consecutive single-letter initials (so "B.E. College", "B. E. College", and
 * "BE College" all normalize to "be college").
 */
export function normalizeSearchText(input: string): string {
  const spaced = input.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!spaced) return '';
  const rawTokens = spaced.split(/\s+/);
  const out: string[] = [];
  let i = 0;
  while (i < rawTokens.length) {
    if (rawTokens[i].length === 1 && /^[a-z]$/.test(rawTokens[i])) {
      let j = i;
      while (j < rawTokens.length && rawTokens[j].length === 1 && /^[a-z]$/.test(rawTokens[j])) {
        j++;
      }
      if (j - i >= 2) {
        out.push(rawTokens.slice(i, j).join(''));
        i = j;
        continue;
      }
    }
    out.push(rawTokens[i]);
    i++;
  }
  return out.join(' ');
}

/** Strips all non-alphanumeric characters and lowercases (so "B. E. College" == "becollege"). */
export function compactSearchText(input: string): string {
  return input.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/**
 * Bounded optimal string alignment (restricted Damerau-Levenshtein) distance.
 * Returns null as soon as the edit distance exceeds maxDist.
 */
export function damerauLevenshteinWithin(a: string, b: string, maxDist: number): number | null {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return null;
  if (la === 0) return lb;
  if (lb === 0) return la;

  const cols = lb + 1;
  const dp = new Int32Array((la + 1) * cols);
  for (let i = 0; i <= la; i++) dp[i * cols] = i;
  for (let j = 0; j <= lb; j++) dp[j] = j;

  for (let i = 1; i <= la; i++) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[(i - 1) * cols + j] + 1,
        dp[i * cols + j - 1] + 1,
        dp[(i - 1) * cols + j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[(i - 2) * cols + j - 2] + 1);
      }
      dp[i * cols + j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return null;
  }
  const dist = dp[la * cols + lb];
  return dist <= maxDist ? dist : null;
}

function maxFuzzyEdits(tokenLen: number): number {
  if (tokenLen >= 7) return 2;
  if (tokenLen >= 4) return 1;
  return 0;
}

interface NodeForms {
  nameL: string;
  nameN: string;
  nameC: string;
  aliasForms: { l: string; n: string; c: string }[];
  candTokens: string[];
}

/** Names never change, so each one is prepared only once. */
const nodeForms = new WeakMap<TransitNode, NodeForms>();

function formsOf(node: TransitNode): NodeForms {
  let forms = nodeForms.get(node);
  if (!forms) {
    const nameN = normalizeSearchText(node.name);
    const aliasForms = (node.aliases ?? []).map((a) => ({
      l: a.toLowerCase(),
      n: normalizeSearchText(a),
      c: compactSearchText(a),
    }));
    forms = {
      nameL: node.name.toLowerCase(),
      nameN,
      nameC: compactSearchText(node.name),
      aliasForms,
      candTokens: [nameN, ...aliasForms.map((a) => a.n)].flatMap((t) => t.split(/\s+/).filter(Boolean)),
    };
    nodeForms.set(node, forms);
  }
  return forms;
}

/** Scores of the latest queries. A stop on many routes would otherwise be scored for each one. */
const recentScores = new Map<string, WeakMap<TransitNode, number>>();
const MAX_RECENT_QUERIES = 8;

export function scoreNodeMatch(
  node: TransitNode,
  query: string,
  options: { includeZone?: boolean } = {}
): number {
  const includeZone = options.includeZone ?? true;
  const key = `${includeZone}|${query}`;
  let scores = recentScores.get(key);
  if (!scores) {
    if (recentScores.size >= MAX_RECENT_QUERIES) {
      recentScores.delete(recentScores.keys().next().value!);
    }
    scores = new WeakMap();
    recentScores.set(key, scores);
  }
  let score = scores.get(node);
  if (score === undefined) {
    score = computeNodeScore(node, query, includeZone);
    scores.set(node, score);
  }
  return score;
}

const HUB_BONUS: Partial<Record<TransitNode['type'], number>> = { metro: 6, rail: 4, bus_stop: 2 };

/** Gives the same answer as the server's stop search, without the wait. */
export function searchNodesLocally(nodes: TransitNode[], query: string, limit: number): TransitNode[] {
  const scored: { node: TransitNode; score: number }[] = [];
  for (const node of nodes) {
    const score = scoreNodeMatch(node, query);
    if (score > 0) scored.push({ node, score: score + (HUB_BONUS[node.type] ?? 0) });
  }
  scored.sort(
    (a, b) => b.score - a.score || (a.node.name < b.node.name ? -1 : a.node.name > b.node.name ? 1 : 0)
  );
  return scored.slice(0, limit).map((s) => s.node);
}

/**
 * Scores a transit node against a free-text query using:
 * 1) raw/normalized/compact exact & prefix & substring matching on name and aliases
 * 2) order-independent multi-token matching
 * 3) Damerau-Levenshtein fuzzy typo matching (e.g. "Sibpur" -> "Shibpur")
 * 4) optional zone matching
 */
function computeNodeScore(node: TransitNode, query: string, includeZone: boolean): number {
  const rawQ = query.trim().toLowerCase();
  const normQ = normalizeSearchText(query);
  const compQ = compactSearchText(query);
  if (!normQ && !compQ) return 0;

  const { nameL, nameN, nameC, aliasForms, candTokens } = formsOf(node);

  if (nameL === rawQ || nameN === normQ || (compQ && nameC === compQ)) return 110;
  if (aliasForms.some((a) => a.l === rawQ || a.n === normQ || (compQ && a.c === compQ))) return 100;
  if (nameN.startsWith(normQ) || (compQ.length >= 2 && nameC.startsWith(compQ))) return 88;
  if (aliasForms.some((a) => a.n.startsWith(normQ) || (compQ.length >= 2 && a.c.startsWith(compQ)))) return 80;
  if (nameN.includes(normQ) || (compQ.length >= 2 && nameC.includes(compQ))) return 66;
  if (aliasForms.some((a) => a.n.includes(normQ) || (compQ.length >= 2 && a.c.includes(compQ)))) return 60;

  const qTokens = normQ.split(/\s+/).filter(Boolean);

  if (qTokens.length > 0) {
    let allExact = true;
    let allFuzzy = true;
    let totalEdits = 0;

    for (const qt of qTokens) {
      if (candTokens.some((ct) => ct === qt || ct.includes(qt))) continue;
      allExact = false;
      const maxD = maxFuzzyEdits(qt.length);
      if (maxD === 0) {
        allFuzzy = false;
        break;
      }
      let best: number | null = null;
      for (const ct of candTokens) {
        const d = damerauLevenshteinWithin(qt, ct, maxD);
        if (d !== null && (best === null || d < best)) best = d;
      }
      if (best === null) {
        allFuzzy = false;
        break;
      }
      totalEdits += best;
    }

    if (allExact) return 54;
    if (allFuzzy && totalEdits > 0) return Math.max(28, 46 - totalEdits * 4);
  }

  if (includeZone) {
    const zoneN = normalizeSearchText(node.zone);
    if (normQ && zoneN.includes(normQ)) return 22;
    if (qTokens.length === 1 && qTokens[0].length >= 5) {
      const zTokens = zoneN.split(/\s+/).filter(Boolean);
      if (zTokens.some((zt) => damerauLevenshteinWithin(qTokens[0], zt, 1) !== null)) return 16;
    }
  }

  return 0;
}

export function matchesNodeQuery(
  node: TransitNode,
  query: string,
  options?: { includeZone?: boolean }
): boolean {
  return scoreNodeMatch(node, query, options) > 0;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

export interface NearbyStopMatch {
  node: TransitNode;
  distanceKm: number;
}

/** Finds the closest transit stops to a geocoded landmark/address coordinate. */
export function findNearestNodes(
  nodes: TransitNode[],
  lat: number,
  lng: number,
  limit = 3,
  maxKm = 2.0
): NearbyStopMatch[] {
  const found: NearbyStopMatch[] = [];
  for (const node of nodes) {
    const d = haversineKm(lat, lng, node.lat, node.lng);
    if (d <= maxKm) found.push({ node, distanceKm: d });
  }
  found.sort((a, b) => a.distanceKm - b.distanceKm);
  return found.slice(0, limit);
}

export function looksLikeCoordinates(input: string): boolean {
  return /^-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+$/.test(input.trim());
}
