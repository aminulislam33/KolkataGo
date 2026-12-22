import type { NetworkLiveResponse, NetworkResponse } from '../types/transit';

/** Overlays current edge conditions onto the cached baseline network. */
export function applyLiveNetwork(
  base: NetworkResponse,
  live: NetworkLiveResponse | null
): NetworkResponse {
  if (!live || Object.keys(live.edges).length === 0) return base;
  return {
    ...base,
    scenario: live.scenario,
    edges: base.edges.map((edge) => {
      const current = live.edges[edge.id];
      if (!current) return edge;
      const liveTimeMin = Math.round(edge.baseTimeMin * current.timeMultiplier * 10) / 10;
      return { ...edge, ...current, liveTimeMin };
    }),
  };
}
