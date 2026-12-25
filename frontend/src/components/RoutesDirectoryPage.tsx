import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ArrowRight, ArrowUpDown, Search, X } from 'lucide-react';
import { DirectorySkeleton, WakingNotice } from './Loading';
import type { NetworkResponse, PlacePoint, TransitNode, TransportMode } from '../types/transit';
import {
  buildCoLocatedNodeMap,
  buildRouteCatalog,
  findStopMatchIndices,
  getMetroInterchanges,
  resolveMatchingNodeIds,
  scoreRouteSearch,
  type CatalogRoute,
} from '../lib/routeCatalog';
import { formatDistance, formatDuration, MODE_META } from '../lib/format';
import { api } from '../lib/api';
import { searchKolkataPlaces } from '../lib/geocode';
import { findNearestNodes, looksLikeCoordinates, scoreNodeMatch } from '../lib/searchMatch';

// Leaflet needs a browser, so the map is left out when pages are built.
const RouteMiniMap = dynamic(() => import('./RouteMiniMap'), { ssr: false });

interface RoutesDirectoryPageProps {
  network: NetworkResponse | null;
  /** The network has been loading for unusually long. */
  slowNetwork: boolean;
  initialMode: 'bus' | 'metro';
  onPlanRoute: (origin: PlacePoint, destination: PlacePoint) => void;
  onOpenPlanner: () => void;
  onOpenContribute: () => void;
}

const MODE_TABS: { id: TransportMode; label: string }[] = [
  { id: 'bus', label: 'Buses & Minibuses' },
  { id: 'metro', label: 'Metro Lines' },
  { id: 'rail', label: 'Suburban Rail' },
  { id: 'auto', label: 'Auto Corridors' },
];

interface RouteEntry {
  route: CatalogRoute;
  score: number;
  fromIdx: number;
  toIdx: number;
}

const METRO_ORDER = ['Blue', 'Green', 'Orange', 'Purple', 'Yellow'];

export function RoutesDirectoryPage({
  network,
  slowNetwork,
  initialMode,
  onPlanRoute,
  onOpenPlanner,
  onOpenContribute,
}: RoutesDirectoryPageProps) {
  const [activeMode, setActiveMode] = useState<TransportMode>(initialMode);
  const [searchTab, setSearchTab] = useState<'code' | 'endpoints'>('code');
  const [query, setQuery] = useState('');
  const [fromQuery, setFromQuery] = useState('');
  const [toQuery, setToQuery] = useState('');
  const [acOnly, setAcOnly] = useState(false);
  const [disruptedOnly, setDisruptedOnly] = useState(false);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [showSuggestField, setShowSuggestField] = useState<'from' | 'to' | null>(null);
  const [fallbackStops, setFallbackStops] = useState<{ placeName: string; node: TransitNode; distanceKm: number }[]>([]);
  const [fallbackLoading, setFallbackLoading] = useState(false);
  const pickedDirSuggestRef = useRef(false);
  const lastDirMissRef = useRef('');
  const detailRef = useRef<HTMLDivElement | null>(null);

  const selectRoute = useCallback((routeId: string) => {
    setSelectedRouteId(routeId);
    if (window.innerWidth < 1024) {
      window.setTimeout(() => {
        detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, []);

  // Typing stays instant; the long route list follows as soon as the device can keep up.
  const listQuery = useDeferredValue(query);
  const listFrom = useDeferredValue(fromQuery);
  const listTo = useDeferredValue(toQuery);

  useEffect(() => {
    setActiveMode(initialMode);
    setSelectedRouteId(null);
  }, [initialMode]);

  const catalog = useMemo(() => buildRouteCatalog(network), [network]);
  const coLocatedMap = useMemo(() => buildCoLocatedNodeMap(network), [network]);
  const endpointNodeIds = useMemo(
    () => ({
      fromIds: resolveMatchingNodeIds(network, listFrom, coLocatedMap),
      toIds: resolveMatchingNodeIds(network, listTo, coLocatedMap),
    }),
    [network, listFrom, listTo, coLocatedMap]
  );

  const metroLines = useMemo(() => {
    return catalog
      .filter((r) => r.mode === 'metro')
      .sort((a, b) => {
        const ia = METRO_ORDER.indexOf(a.code);
        const ib = METRO_ORDER.indexOf(b.code);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });
  }, [catalog]);

  const metroInterchanges = useMemo(() => getMetroInterchanges(metroLines), [metroLines]);

  const modeCounts = useMemo(() => {
    const counts: Record<TransportMode, number> = { metro: 0, rail: 0, bus: 0, auto: 0, walk: 0 };
    for (const r of catalog) counts[r.mode]++;
    return counts;
  }, [catalog]);

  const stopSuggestions = useMemo(() => {
    if (!network || !showSuggestField) return [];
    const q = (showSuggestField === 'from' ? fromQuery : toQuery).trim();
    const pool = activeMode === 'metro' ? network.nodes.filter((n) => n.type === 'metro') : network.nodes;
    if (!q) return pool.slice(0, 8);
    return pool
      .map((node) => ({ node, score: scoreNodeMatch(node, q) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.node.name.localeCompare(b.node.name))
      .slice(0, 8)
      .map((x) => x.node);
  }, [network, showSuggestField, fromQuery, toQuery, activeMode]);

  // Map-search fallback: when no local stop matches a From/To query, geocode via Photon
  // and suggest the closest transit stops to that landmark or shop.
  useEffect(() => {
    if (!network || !showSuggestField) {
      setFallbackStops([]);
      setFallbackLoading(false);
      return;
    }
    const q = (showSuggestField === 'from' ? fromQuery : toQuery).trim();
    if (q.length < 2 || stopSuggestions.length > 0) {
      setFallbackStops([]);
      setFallbackLoading(false);
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      setFallbackLoading(true);
      try {
        const places = await searchKolkataPlaces(q, 2, ctrl.signal);
        if (ctrl.signal.aborted) return;
        const pool = activeMode === 'metro' ? network.nodes.filter((n) => n.type === 'metro') : network.nodes;
        const items: { placeName: string; node: TransitNode; distanceKm: number }[] = [];
        const seen = new Set<string>();
        for (const p of places) {
          for (const near of findNearestNodes(pool, p.lat, p.lng, 2, 2.0)) {
            if (seen.has(near.node.id)) continue;
            seen.add(near.node.id);
            items.push({ placeName: p.name, node: near.node, distanceKm: near.distanceKm });
          }
        }
        setFallbackStops(items.slice(0, 6));
        if (items.length === 0 && q.length >= 3 && !looksLikeCoordinates(q)) {
          const key = `no_results:${q.toLowerCase()}`;
          if (lastDirMissRef.current !== key) {
            lastDirMissRef.current = key;
            api.recordSearchMiss(q, 'directory', 'no_results');
          }
        }
      } finally {
        if (!ctrl.signal.aborted) setFallbackLoading(false);
      }
    }, 260);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [network, showSuggestField, fromQuery, toQuery, stopSuggestions.length, activeMode]);

  const filteredRoutes = useMemo(() => {
    const base = catalog.filter((r) => r.mode === activeMode);
    const out: RouteEntry[] = [];

    for (const r of base) {
      if (acOnly && !r.ac) continue;
      if (disruptedOnly && !r.hasDisruption) continue;

      if (searchTab === 'code') {
        const s = scoreRouteSearch(r, listQuery);
        if (s > 0) out.push({ route: r, score: s, fromIdx: -1, toIdx: -1 });
      } else {
        const match = findStopMatchIndices(r, listFrom, listTo, endpointNodeIds);
        if (match.valid) {
          const segLen =
            match.fromIdx >= 0 && match.toIdx >= 0 ? Math.abs(match.toIdx - match.fromIdx) : 99;
          out.push({ route: r, score: 100 - Math.min(segLen, 90), fromIdx: match.fromIdx, toIdx: match.toIdx });
        }
      }
    }

    if (listQuery.trim() || listFrom.trim() || listTo.trim()) {
      out.sort((a, b) => b.score - a.score || a.route.code.localeCompare(b.route.code, undefined, { numeric: true }));
    } else if (activeMode === 'metro') {
      out.sort((a, b) => {
        const ia = METRO_ORDER.indexOf(a.route.code);
        const ib = METRO_ORDER.indexOf(b.route.code);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });
    }

    return out;
  }, [catalog, activeMode, searchTab, listQuery, listFrom, listTo, endpointNodeIds, acOnly, disruptedOnly]);

  // Keep a valid selected route whenever filters change.
  const activeEntry = useMemo(() => {
    if (filteredRoutes.length === 0) return null;
    return filteredRoutes.find((e) => e.route.routeId === selectedRouteId) ?? filteredRoutes[0];
  }, [filteredRoutes, selectedRouteId]);

  function handlePlan(route: CatalogRoute, fromIdx: number, toIdx: number) {
    const start = fromIdx >= 0 ? route.stops[fromIdx] : route.origin;
    const end = toIdx >= 0 ? route.stops[toIdx] : route.destination;
    onPlanRoute(
      { name: start.name, lat: start.lat, lng: start.lng, source: 'node', nodeId: start.id },
      { name: end.name, lat: end.lat, lng: end.lng, source: 'node', nodeId: end.id }
    );
  }

  function handleSwapEndpoints() {
    setFromQuery(toQuery);
    setToQuery(fromQuery);
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F6F9FC]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Page Heading */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-[0.16em] text-[#004B8D]">
              Kolkata Transit Directory
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight text-[#0B2D4D] mt-1">
              {activeMode === 'metro' ? 'Kolkata Metro Lines' : 'Bus, Minibus & Rail Routes'}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              {activeMode === 'metro'
                ? 'Explore all 5 operational Kolkata Metro corridors, real track alignments, and every station interchange.'
                : 'Search any route by number, corridor name, or source and destination stops with full stop-by-stop timelines.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              onClick={onOpenContribute}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-white border border-slate-200 hover:border-[#009B5D]/50 text-slate-700 hover:text-[#009B5D] px-4 py-2.5 text-xs sm:text-sm font-bold shadow-sm transition"
            >
              + Add / Correct Route
            </button>
          </div>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap">
          {MODE_TABS.map((tab) => {
            const active = activeMode === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveMode(tab.id);
                  setAcOnly(false);
                  setSelectedRouteId(null);
                  setShowSuggestField(null);
                }}
                className={`shrink-0 whitespace-nowrap px-4 py-2 rounded-full text-xs sm:text-sm font-bold transition ${
                  active
                    ? 'bg-[#0B2D4D] text-white shadow-sm'
                    : 'bg-white border border-slate-200 text-slate-600 hover:text-[#004B8D] hover:border-slate-300'
                }`}
              >
                {tab.label}
                {network && (
                  <span
                    className={`ml-2 text-[11px] font-semibold ${
                      active ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {modeCounts[tab.id]}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Search & Filters Bar */}
        <div className="rounded-2xl bg-white border border-slate-200/90 shadow-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl bg-slate-100 p-1">
              <button
                onClick={() => setSearchTab('code')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  searchTab === 'code'
                    ? 'bg-white text-[#004B8D] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Route or stop
              </button>
              <button
                onClick={() => setSearchTab('endpoints')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  searchTab === 'endpoints'
                    ? 'bg-white text-[#004B8D] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                From – To
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeMode === 'bus' && (
                <button
                  onClick={() => setAcOnly((v) => !v)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border transition ${
                    acOnly
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  AC Only
                </button>
              )}
              <button
                onClick={() => setDisruptedOnly((v) => !v)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border transition ${
                  disruptedOnly
                    ? 'bg-amber-500 text-white border-amber-500'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Disrupted Only
              </button>
              {(query || fromQuery || toQuery || acOnly || disruptedOnly) && (
                <button
                  onClick={() => {
                    setQuery('');
                    setFromQuery('');
                    setToQuery('');
                    setAcOnly(false);
                    setDisruptedOnly(false);
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 px-2"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {searchTab === 'code' ? (
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  activeMode === 'metro'
                    ? 'Line or station, e.g. Esplanade'
                    : 'Route or stop, e.g. 45B or Airport'
                }
                className="w-full rounded-xl bg-slate-50 border border-slate-200 pl-10 pr-10 py-2.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#004B8D]/20 focus:border-[#004B8D]"
              />
              {query && (
                <button
                  onClick={() => setQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          ) : (
            <div className="relative grid sm:grid-cols-[1fr_auto_1fr] gap-2.5 items-center">
              <div className="relative">
                <input
                  value={fromQuery}
                  onFocus={() => {
                    pickedDirSuggestRef.current = false;
                    setShowSuggestField('from');
                  }}
                  onBlur={() => {
                    const q = fromQuery.trim();
                    const picked = pickedDirSuggestRef.current;
                    window.setTimeout(() => {
                      if (!picked && q.length >= 3 && !looksLikeCoordinates(q) && stopSuggestions.length > 0 && filteredRoutes.length === 0) {
                        const key = `abandoned:${q.toLowerCase()}`;
                        if (lastDirMissRef.current !== key) {
                          lastDirMissRef.current = key;
                          api.recordSearchMiss(q, 'directory', 'abandoned');
                        }
                      }
                      setShowSuggestField(null);
                    }, 160);
                  }}
                  onChange={(e) => setFromQuery(e.target.value)}
                  placeholder="From stop (e.g. Sealdah, Howrah, Gariahat)..."
                  className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#004B8D]/20 focus:border-[#004B8D]"
                />
                {showSuggestField === 'from' && (stopSuggestions.length > 0 || fallbackStops.length > 0 || fallbackLoading) && (
                  <StopSuggestionDropdown
                    nodes={stopSuggestions}
                    fallbackStops={fallbackStops}
                    fallbackLoading={fallbackLoading}
                    onPick={(n) => {
                      pickedDirSuggestRef.current = true;
                      setFromQuery(n.name);
                      setShowSuggestField(null);
                    }}
                  />
                )}
              </div>

              <button
                onClick={handleSwapEndpoints}
                title="Swap source and destination"
                className="justify-self-center p-2 rounded-full border border-slate-200 bg-white text-slate-500 hover:text-[#004B8D] hover:bg-slate-50 transition"
              >
                <ArrowUpDown className="w-4 h-4" />
              </button>

              <div className="relative">
                <input
                  value={toQuery}
                  onFocus={() => {
                    pickedDirSuggestRef.current = false;
                    setShowSuggestField('to');
                  }}
                  onBlur={() => {
                    const q = toQuery.trim();
                    const picked = pickedDirSuggestRef.current;
                    window.setTimeout(() => {
                      if (!picked && q.length >= 3 && !looksLikeCoordinates(q) && stopSuggestions.length > 0 && filteredRoutes.length === 0) {
                        const key = `abandoned:${q.toLowerCase()}`;
                        if (lastDirMissRef.current !== key) {
                          lastDirMissRef.current = key;
                          api.recordSearchMiss(q, 'directory', 'abandoned');
                        }
                      }
                      setShowSuggestField(null);
                    }, 160);
                  }}
                  onChange={(e) => setToQuery(e.target.value)}
                  placeholder="To stop (e.g. Airport, Salt Lake, Barisha)..."
                  className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#004B8D]/20 focus:border-[#004B8D]"
                />
                {showSuggestField === 'to' && (stopSuggestions.length > 0 || fallbackStops.length > 0 || fallbackLoading) && (
                  <StopSuggestionDropdown
                    nodes={stopSuggestions}
                    fallbackStops={fallbackStops}
                    fallbackLoading={fallbackLoading}
                    onPick={(n) => {
                      pickedDirSuggestRef.current = true;
                      setToQuery(n.name);
                      setShowSuggestField(null);
                    }}
                  />
                )}
              </div>
            </div>
          )}
        </div>

        {/* Dedicated Metro Overview Strip */}
        {activeMode === 'metro' && metroLines.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {metroLines.map((line) => {
              const selected = activeEntry?.route.routeId === line.routeId;
              return (
                <button
                  key={line.routeId}
                  onClick={() => selectRoute(line.routeId)}
                  className={`rounded-2xl bg-white border p-4 text-left transition ${
                    selected
                      ? 'border-[#0B2D4D] ring-2 ring-[#0B2D4D]/15 shadow-float'
                      : 'border-slate-200 hover:border-slate-300 shadow-card'
                  }`}
                >
                  <div
                    className="h-1.5 w-10 rounded-full mb-2.5"
                    style={{ backgroundColor: line.lineColor }}
                  />
                  <div className="text-sm font-extrabold text-slate-900">{line.code} Line</div>
                  <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                    {line.stops.length} stations · {formatDistance(line.totalDistanceKm)}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Master-Detail Split Layout */}
        {!network ? (
          <div className="space-y-4">
            {slowNetwork && <WakingNotice />}
            <DirectorySkeleton withLineTiles={activeMode === 'metro'} />
          </div>
        ) : filteredRoutes.length === 0 ? (
          <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-10 text-center space-y-2">
            <div className="text-base font-bold text-slate-800">No matching routes found</div>
            <p className="text-sm text-slate-500">
              Try a shorter route number (like <code className="bg-slate-100 px-1.5 py-0.5 rounded">45</code> or{' '}
              <code className="bg-slate-100 px-1.5 py-0.5 rounded">AC-9</code>), switch to{' '}
              <strong>From – To</strong>, or plan a multi-modal transfer in the Trip Planner.
            </p>
            <button
              onClick={onOpenPlanner}
              className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#004B8D] text-white px-4 py-2 text-xs font-bold"
            >
              Open Trip Planner
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="grid lg:grid-cols-[400px_1fr] gap-5 items-start">
            {/* Left Route List */}
            <RouteList
              entries={filteredRoutes}
              selectedId={activeEntry?.route.routeId ?? null}
              onSelect={selectRoute}
            />

            {/* Right Detail Pane: Real Map Preview + Full Stop-by-Stop Timeline */}
            {activeEntry && (
              <div ref={detailRef} className="scroll-mt-20">
                <RouteDetailPane
                  route={activeEntry.route}
                  fromIdx={activeEntry.fromIdx}
                  toIdx={activeEntry.toIdx}
                  metroInterchanges={activeMode === 'metro' ? metroInterchanges : null}
                  onPlan={() => handlePlan(activeEntry.route, activeEntry.fromIdx, activeEntry.toIdx)}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Separate from the page, so that typing does not redraw hundreds of cards on every key. */
const RouteList = memo(function RouteList({
  entries,
  selectedId,
  onSelect,
}: {
  entries: RouteEntry[];
  selectedId: string | null;
  onSelect: (routeId: string) => void;
}) {
  return (
    <div className="space-y-2 max-h-[52vh] lg:max-h-[calc(100vh-14rem)] overflow-y-auto slim-scroll pr-1">
      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1 pb-1">
        {entries.length} {entries.length === 1 ? 'route' : 'routes'} found
      </div>
      {entries.map(({ route, fromIdx, toIdx }) => {
        const selected = selectedId === route.routeId;
        const matchedSeg = fromIdx >= 0 && toIdx >= 0 ? Math.abs(toIdx - fromIdx) : null;
        return (
          <button
            key={route.routeId}
            onClick={() => onSelect(route.routeId)}
            className={`w-full text-left rounded-2xl border p-3.5 transition-colors [content-visibility:auto] [contain-intrinsic-size:auto_104px] ${
              selected
                ? 'bg-white border-[#004B8D] ring-2 ring-[#004B8D]/15 shadow-float'
                : 'bg-white border-slate-200 hover:border-slate-300 shadow-sm'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-extrabold text-white tracking-tight"
                  style={{ backgroundColor: route.lineColor }}
                >
                  {route.code}
                </span>
                <span className="text-xs font-bold text-slate-900 truncate">
                  {route.origin.name} → {route.destination.name}
                </span>
              </div>
              {route.ac && (
                <span className="shrink-0 rounded-full bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                  AC
                </span>
              )}
            </div>

            <div className="text-[11px] text-slate-500 mt-1 truncate">{route.routeName}</div>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-600">
              <span>{route.stops.length} stops</span>
              <span>·</span>
              <span>{formatDistance(route.totalDistanceKm)}</span>
              <span>·</span>
              <span>{formatDuration(route.totalTimeMin)}</span>
              <span>·</span>
              <span className={route.isBidirectional ? 'text-emerald-700' : 'text-amber-700'}>
                {route.isBidirectional ? 'Two-way' : 'One-way loop'}
              </span>
              {matchedSeg !== null && (
                <span className="ml-auto font-bold text-[#004B8D]">
                  {matchedSeg} {matchedSeg === 1 ? 'stop' : 'stops'} apart
                </span>
              )}
              {route.hasDisruption && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                  Alert
                </span>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
});

function StopSuggestionDropdown({
  nodes,
  fallbackStops,
  fallbackLoading,
  onPick,
}: {
  nodes: TransitNode[];
  fallbackStops: { placeName: string; node: TransitNode; distanceKm: number }[];
  fallbackLoading: boolean;
  onPick: (n: TransitNode) => void;
}) {
  return (
    <div className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-xl bg-white border border-slate-200 shadow-float overflow-hidden max-h-60 overflow-y-auto slim-scroll">
      {nodes.map((n) => (
        <button
          key={n.id}
          type="button"
          onMouseDown={() => onPick(n)}
          className="w-full text-left px-3.5 py-2 hover:bg-slate-50 border-b border-slate-100 last:border-b-0 flex items-center justify-between gap-2"
        >
          <span className="text-xs font-semibold text-slate-800 truncate">{n.name}</span>
          <span className="text-[10px] font-medium text-slate-400 shrink-0">{n.zone}</span>
        </button>
      ))}
      {nodes.length === 0 && fallbackLoading && (
        <div className="px-3.5 py-2 text-[11px] text-slate-500">Searching nearby stops on map...</div>
      )}
      {nodes.length === 0 && fallbackStops.length > 0 && (
        <>
          <div className="px-3.5 py-1 bg-blue-50/70 text-[10px] font-bold uppercase tracking-wider text-[#004B8D]">
            Nearest stops from map search
          </div>
          {fallbackStops.map((f) => (
            <button
              key={`${f.placeName}_${f.node.id}`}
              type="button"
              onMouseDown={() => onPick(f.node)}
              className="w-full text-left px-3.5 py-2 hover:bg-blue-50/40 border-b border-slate-100 last:border-b-0 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-800 truncate">{f.node.name}</div>
                <div className="text-[10px] text-slate-500 truncate">
                  Near {f.placeName} · {formatDistance(f.distanceKm)}
                </div>
              </div>
              <span className="text-[10px] font-medium text-slate-400 shrink-0">{f.node.zone}</span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}

function RouteDetailPane({
  route,
  fromIdx,
  toIdx,
  metroInterchanges,
  onPlan,
}: {
  route: CatalogRoute;
  fromIdx: number;
  toIdx: number;
  metroInterchanges: Map<string, string[]> | null;
  onPlan: () => void;
}) {
  const highlightLow = fromIdx >= 0 && toIdx >= 0 ? Math.min(fromIdx, toIdx) : -1;
  const highlightHigh = fromIdx >= 0 && toIdx >= 0 ? Math.max(fromIdx, toIdx) : -1;

  return (
    <div className="rounded-2xl bg-white border border-slate-200/90 shadow-float overflow-hidden">
      {/* Header */}
      <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="rounded-lg px-2.5 py-1 text-xs font-extrabold text-white"
              style={{ backgroundColor: route.lineColor }}
            >
              {route.mode === 'metro' ? `${route.code} Line` : route.code}
            </span>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {MODE_META[route.mode].label}
            </span>
            {route.ac && (
              <span className="rounded-full bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10px] font-bold text-sky-700">
                AC Service
              </span>
            )}
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                route.isBidirectional
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-800'
              }`}
            >
              {route.isBidirectional ? 'Both directions' : 'One-way directed loop'}
            </span>
          </div>
          <h2 className="text-lg font-extrabold text-[#0B2D4D] leading-snug">{route.routeName}</h2>
          <p className="text-xs text-slate-500">
            {route.stops.length} stops · {formatDistance(route.totalDistanceKm)} · est. end-to-end{' '}
            {formatDuration(route.totalTimeMin)}
          </p>
        </div>

        <button
          onClick={onPlan}
          className="shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-[#004B8D] hover:bg-[#003a6e] text-white px-4 py-2.5 text-xs font-bold shadow-sm transition"
        >
          Plan This Trip
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Real OSRM / OSM Mini Map */}
      <div className="h-56 sm:h-72 w-full bg-slate-100 border-b border-slate-100 relative z-0">
        <RouteMiniMap route={route} fromIdx={fromIdx} toIdx={toIdx} />
      </div>

      {/* Stop-by-Stop Vertical Timeline */}
      <div className="p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            {route.mode === 'metro' ? 'Station-by-Station Order' : 'Complete Stop Sequence'} ({route.stops.length})
          </h3>
          {highlightLow >= 0 && (
            <span className="text-[11px] font-bold text-[#004B8D]">
              Highlighted match: {highlightHigh - highlightLow} segments
            </span>
          )}
        </div>

        <ol className="relative space-y-0">
          {route.stops.map((stop, idx) => {
            const isFirst = idx === 0;
            const isLast = idx === route.stops.length - 1;
            const inHighlight =
              (highlightLow >= 0 && idx >= highlightLow && idx <= highlightHigh) ||
              idx === fromIdx ||
              idx === toIdx;
            const isEndpointMatch = idx === fromIdx || idx === toIdx;
            const sharedLines = metroInterchanges
              ? (metroInterchanges.get(stop.name.toLowerCase()) ?? []).filter((l) => l !== route.code)
              : [];

            return (
              <li key={`${stop.id}-${idx}`} className="relative flex items-start gap-3.5 pb-3.5 last:pb-0">
                {/* Vertical connector line */}
                {!isLast && (
                  <span
                    className="absolute left-[7px] top-4 bottom-0 w-[2px]"
                    style={{
                      backgroundColor:
                        highlightLow >= 0 && idx >= highlightLow && idx < highlightHigh
                          ? route.lineColor
                          : '#e2e8f0',
                    }}
                  />
                )}

                {/* Stop dot */}
                <span
                  className="relative z-10 mt-1 w-4 h-4 rounded-full border-2 shrink-0 bg-white"
                  style={{
                    borderColor: isEndpointMatch
                      ? '#0B2D4D'
                      : isFirst || isLast || inHighlight
                      ? route.lineColor
                      : '#cbd5e1',
                    backgroundColor: isEndpointMatch
                      ? '#F5B700'
                      : isFirst || isLast
                      ? route.lineColor
                      : '#ffffff',
                  }}
                />

                <div className="flex-1 min-w-0 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span
                      className={`text-sm ${
                        isFirst || isLast || isEndpointMatch
                          ? 'font-bold text-[#0B2D4D]'
                          : inHighlight
                          ? 'font-semibold text-slate-900'
                          : 'font-medium text-slate-700'
                      }`}
                    >
                      {stop.name}
                    </span>
                    <span className="ml-2 text-[11px] text-slate-400">{stop.zone}</span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isFirst && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                        Start
                      </span>
                    )}
                    {isLast && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                        End
                      </span>
                    )}
                    {sharedLines.map((l) => (
                      <span
                        key={l}
                        className="rounded-full bg-[#0B2D4D] px-2 py-0.5 text-[10px] font-bold text-white"
                      >
                        Interchange · {l}
                      </span>
                    ))}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
