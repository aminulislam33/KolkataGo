import fs from 'node:fs';
import path from 'node:path';

/**
 * Fetches real Kolkata public transit route relations (Metro, Suburban Rail,
 * and Bus corridors) from OpenStreetMap's Overpass API (fast global mirror
 * overpass.openstreetmap.fr) and caches snapshots in data/raw/.
 */

const BBOX = '22.40,88.24,22.68,88.51';
const RAW_DIR = path.resolve(process.cwd(), 'data', 'raw');
const ENDPOINTS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
];

async function queryOverpass(name, ql) {
  let lastErr = null;
  for (const url of ENDPOINTS) {
    try {
      console.log(`[${name}] Querying ${url} ...`);
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': 'KolkataGoTransitBuilder/1.0',
        },
        body: `data=${encodeURIComponent(ql)}`,
        signal: AbortSignal.timeout(90_000),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 180)}`);
      }
      const text = await res.text();
      if (!text.trim().startsWith('{')) {
        throw new Error(`Non-JSON response: ${text.slice(0, 180)}`);
      }
      const data = JSON.parse(text);
      console.log(`[${name}] Received ${data.elements?.length ?? 0} elements`);
      return data;
    } catch (err) {
      lastErr = err;
      console.warn(`[${name}] Failed on ${url}: ${err.message}`);
    }
  }
  throw lastErr || new Error(`All Overpass endpoints failed for ${name}`);
}

async function main() {
  fs.mkdirSync(RAW_DIR, { recursive: true });

  // 1. Metro & Suburban Rail stations (exact OSM coordinates)
  const stationsQL = `
[out:json][timeout:45];
(
  node["railway"="station"](${BBOX});
  node["railway"="halt"](${BBOX});
);
out body;
`;
  const stations = await queryOverpass('stations', stationsQL);
  fs.writeFileSync(path.join(RAW_DIR, 'osm_stations.json'), JSON.stringify(stations));

  // 2. Metro (subway) relations + full curved track geometry
  const metroQL = `
[out:json][timeout:60];
(
  relation["type"="route"]["route"="subway"](${BBOX});
  relation["type"="route"]["route"="metro"](${BBOX});
);
out geom;
`;
  const metro = await queryOverpass('metro', metroQL);
  fs.writeFileSync(path.join(RAW_DIR, 'osm_metro.json'), JSON.stringify(metro));

  // 3. Suburban Rail relations + full curved rail geometry
  const railQL = `
[out:json][timeout:60];
(
  relation["type"="route"]["route"="train"](${BBOX});
  relation["type"="route"]["route"="railway"](${BBOX});
);
out geom;
`;
  const rail = await queryOverpass('rail', railQL);
  fs.writeFileSync(path.join(RAW_DIR, 'osm_rail.json'), JSON.stringify(rail));

  // 4. Bus route relations inside Kolkata (with full curved road geometry)
  const busQL = `
[out:json][timeout:90];
relation["type"="route"]["route"="bus"](${BBOX});
out geom;
`;
  const bus = await queryOverpass('bus', busQL);
  fs.writeFileSync(path.join(RAW_DIR, 'osm_bus.json'), JSON.stringify(bus));

  console.log('All raw OSM snapshots saved to data/raw/');
}

main().catch((err) => {
  console.error('OSM fetch failed:', err);
  process.exit(1);
});
