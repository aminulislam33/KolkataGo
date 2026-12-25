/**
 * Applies fares that riders have confirmed. A route in custom_routes.json can carry
 *   "knownFares": { "from": "<stop id>", "fares": { "<stop id>": <rupees>, ... } }
 * and the money between two known stops is then spread over the stops in between by distance.
 *
 * `node scripts/known_fares.mjs` updates the finished network without rebuilding the rest of it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function applyKnownFares(network, routes) {
  for (const route of routes) {
    if (!route.knownFares) continue;
    const boarding = route.boardingFareInr ?? 10;
    const edges = network.edges.filter((e) => e.routeId === route.routeId);
    const between = (a, b) =>
      edges.filter((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));

    const fares = new Map(Object.entries(route.knownFares.fares));
    const start = route.stops.indexOf(route.knownFares.from);
    if (start === -1) throw new Error(`${route.routeId}: unknown stop ${route.knownFares.from}`);
    for (const stop of fares.keys()) {
      if (!route.stops.includes(stop)) throw new Error(`${route.routeId}: unknown stop ${stop}`);
    }

    for (const step of [1, -1]) {
      let section = [];
      let paid = boarding;
      for (let i = start; route.stops[i + step]; i += step) {
        const pair = between(route.stops[i], route.stops[i + step]);
        if (pair.length === 0) throw new Error(`${route.routeId}: missing link at ${route.stops[i]}`);
        section.push(pair);
        const fare = fares.get(route.stops[i + step]);
        if (fare === undefined) continue;
        if (fare < paid) throw new Error(`${route.routeId}: fare falls at ${route.stops[i + step]}`);

        // Whole tenths, because the server rounds to those after every stop.
        const total = section.reduce((sum, p) => sum + p[0].distanceKm, 0);
        const tenths = Math.round((fare - paid) * 10);
        let km = 0;
        let given = 0;
        for (const links of section) {
          km += links[0].distanceKm;
          const upTo = Math.round((tenths * km) / total);
          for (const link of links) {
            link.fareInr = (upTo - given) / 10;
            link.boardingFareInr = boarding;
          }
          given = upTo;
        }
        section = [];
        paid = fare;
      }
      if (section.length > 0) throw new Error(`${route.routeId}: no fare for the last stop`);
    }
    console.log(`Known fares applied to ${route.routeId}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const networkPath = path.join(ROOT, 'data/kolkata_network.json');
  const custom = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/raw/custom_routes.json'), 'utf8'));
  const network = JSON.parse(fs.readFileSync(networkPath, 'utf8'));
  applyKnownFares(network, custom.routes);
  fs.writeFileSync(networkPath, JSON.stringify(network));
}
