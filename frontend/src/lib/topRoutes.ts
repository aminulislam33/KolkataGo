import type { RouteOption } from '../types/transit';

/** How many routes are shown before "Show more". */
const SHORT_LIST_SIZE = 6;

/** The routes behind the Fastest / Cheapest / Fewest hops tiles. */
export function pickHighlights(routes: RouteOption[]) {
  return {
    fastest: routes.reduce((a, b) => (a.totalTimeMin <= b.totalTimeMin ? a : b)),
    cheapest: routes.reduce((a, b) => (a.totalFareInr <= b.totalFareInr ? a : b)),
    fewest: routes.reduce((a, b) =>
      a.transfers < b.transfers || (a.transfers === b.transfers && a.totalTimeMin < b.totalTimeMin)
        ? a
        : b
    ),
  };
}

/**
 * A short list that still shows the real choices: the highlights, then the best route for each
 * way of travelling (such as Metro, or Rail + Bus), then the next best ones. Keeps the given order.
 */
export function shortListRoutes(routes: RouteOption[], selectedId: string | null): RouteOption[] {
  if (routes.length <= SHORT_LIST_SIZE + 1) return routes;
  const { fastest, cheapest, fewest } = pickHighlights(routes);
  const picked = new Set<RouteOption>([fastest, cheapest, fewest]);

  const seenModes = new Set([...picked].map(modeKey));
  for (const route of routes) {
    if (picked.size >= SHORT_LIST_SIZE) break;
    if (seenModes.has(modeKey(route))) continue;
    seenModes.add(modeKey(route));
    picked.add(route);
  }
  for (const route of routes) {
    if (picked.size >= SHORT_LIST_SIZE) break;
    picked.add(route);
  }
  // The open route must never drop off the list or the map.
  const selected = routes.find((r) => r.id === selectedId);
  if (selected) picked.add(selected);
  return routes.filter((r) => picked.has(r));
}

function modeKey(route: RouteOption): string {
  return [...route.modesUsed].sort().join('+');
}
