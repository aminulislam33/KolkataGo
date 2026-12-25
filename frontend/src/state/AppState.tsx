'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type {
  AppPage,
  ConditionsResponse,
  CreateReportRequest,
  LatLng,
  NetworkLiveResponse,
  NetworkResponse,
  PlacePoint,
  RouteObjective,
  RouteOption,
  SiteStats,
  TrafficScenario,
  TransitNode,
  TransitReport,
  TransportMode,
} from '../types/transit';
import type { ReportDraft } from '../components/ReportModal';
import { useSlowLoading } from '../components/Loading';
import { api, friendlyError } from '../lib/api';
import { applyLiveNetwork } from '../lib/liveNetwork';
import { pageFromLegacyHash, pageFromPath, pathFor } from '../lib/pages';
import { addRecentTrip } from '../lib/storage';

const DEFAULT_ORIGIN: PlacePoint = {
  name: 'Esplanade Metro',
  lat: 22.563614,
  lng: 88.35121,
  source: 'node',
  nodeId: 'm_blue_esplanade',
};

/** The only pages that show routes. The network is a large download, so the others skip it. */
const NETWORK_PAGES: ReadonlySet<AppPage | undefined> = new Set<AppPage>([
  'planner',
  'routes',
  'metro',
  'contribute',
  'admin',
]);

function routeLegSignature(opt: RouteOption): string {
  return opt.legs
    .filter((l) => l.mode !== 'walk')
    .map((l) => `${l.mode}:${l.routeId}`)
    .join('|');
}

/**
 * The server makes new ids for every answer. Reusing the old id for the same trip keeps the
 * selection, the open itinerary and the map view in place when routes refresh by themselves.
 */
function keepRouteIds(next: RouteOption[], prev: RouteOption[]): RouteOption[] {
  const known = new Map(prev.map((r) => [routeLegSignature(r), r.id]));
  return next.map((route) => {
    const signature = routeLegSignature(route);
    const id = known.get(signature);
    known.delete(signature);
    return id ? { ...route, id } : route;
  });
}

/** Lives above the pages, so a planned trip and the loaded network survive moving between them. */
function useAppStateValue() {
  const router = useRouter();
  const pathname = usePathname();
  const page = pageFromPath(pathname);
  const [stats, setStats] = useState<SiteStats | null>(null);

  const [baseNetwork, setBaseNetwork] = useState<NetworkResponse | null>(null);
  const [liveNetwork, setLiveNetwork] = useState<NetworkLiveResponse | null>(null);
  const network = useMemo(
    () => baseNetwork && applyLiveNetwork(baseNetwork, liveNetwork),
    [baseNetwork, liveNetwork]
  );
  // Stays on once needed, so that moving between pages keeps the live connection.
  const [needsNetwork, setNeedsNetwork] = useState(false);
  const onNetworkPage = NETWORK_PAGES.has(page);
  useEffect(() => {
    if (onNetworkPage) setNeedsNetwork(true);
  }, [onNetworkPage]);
  const slowNetwork = useSlowLoading(needsNetwork && !network);
  // The viewer's own pick; undefined follows the city-wide default.
  const chosenScenarioRef = useRef<TrafficScenario | undefined>(undefined);
  const [conditions, setConditions] = useState<ConditionsResponse | null>(null);
  const [origin, setOrigin] = useState<PlacePoint | null>(DEFAULT_ORIGIN);
  const [destination, setDestination] = useState<PlacePoint | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'locating' | 'ready' | 'fallback'>('locating');
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(null);

  const [objective, setObjective] = useState<RouteObjective>('fastest');
  const [luggage, setLuggage] = useState(false);
  const [preferAc, setPreferAc] = useState(false);
  const [departAt, setDepartAt] = useState<string | null>(null);
  const [dayOfWeek, setDayOfWeek] = useState<number | null>(null);
  const [lastDepartInfo, setLastDepartInfo] = useState<{ departAtIst: string; dayOfWeek: number } | null>(null);
  const [sheetObstructsTop, setSheetObstructsTop] = useState(false);
  const [highlightedLegIndex, setHighlightedLegIndex] = useState<number | null>(null);
  const [mobileSheetBottomRatio, setMobileSheetBottomRatio] = useState(0.54);
  const [sheetFitKey, setSheetFitKey] = useState(0);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [recentTripsVersion, setRecentTripsVersion] = useState(0);

  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [snappedInfo, setSnappedInfo] = useState<{ origin: number; destination: number } | null>(null);
  const [loadingRoutes, setLoadingRoutes] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  const [visibleModes, setVisibleModes] = useState<Record<TransportMode, boolean>>({
    metro: true,
    rail: true,
    bus: true,
    auto: true,
    walk: true,
  });
  const [showIncidents, setShowIncidents] = useState(true);
  const [layersOpen, setLayersOpen] = useState(false);
  const [conditionsOpen, setConditionsOpen] = useState(false);
  const [busyScenario, setBusyScenario] = useState(false);

  const [reportDraft, setReportDraft] = useState<ReportDraft | null>(null);
  const [pickedReportCoords, setPickedReportCoords] = useState<LatLng | null>(null);
  const [pickMode, setPickMode] = useState<'origin' | 'destination' | 'report' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const routeAbortRef = useRef<AbortController | null>(null);
  const routeReqIdRef = useRef(0);
  const originRef = useRef<PlacePoint | null>(origin);
  const routesRef = useRef<RouteOption[]>(routes);
  // The request behind the routes on screen; null when there are none to keep.
  const shownRequestRef = useRef<string | null>(null);
  originRef.current = origin;
  routesRef.current = routes;
  const selectedRouteIdRef = useRef<string | null>(selectedRouteId);
  selectedRouteIdRef.current = selectedRouteId;

  const navigate = useCallback((next: AppPage) => router.push(pathFor(next)), [router]);

  useEffect(() => {
    if (pathname !== '/') return;
    const openLegacyLink = () => {
      const target = pageFromLegacyHash(window.location.hash);
      if (target) router.replace(pathFor(target));
    };
    openLegacyLink();
    window.addEventListener('hashchange', openLegacyLink);
    return () => window.removeEventListener('hashchange', openLegacyLink);
  }, [pathname, router]);

  // Increment real SQLite visitor counter once per browser session.
  useEffect(() => {
    const key = 'kolkata_go_visited_session';
    const already = sessionStorage.getItem(key);
    let retry: number | undefined;
    let stopped = false;
    const load = () => {
      const req = already ? api.getStats() : api.recordVisit();
      req
        .then((s) => {
          setStats(s);
          if (!already) sessionStorage.setItem(key, '1');
        })
        .catch(() => {
          // Backend may still be booting.
          if (!stopped) retry = window.setTimeout(load, 10000);
        });
    };
    load();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 3200);
  }, []);

  const refreshNetwork = useCallback(async () => {
    try {
      const next = await api.getNetworkIfChanged();
      if (next) setBaseNetwork(next);
      return true;
    } catch {
      return false;
    }
  }, []);

  const refreshLive = useCallback(async () => {
    const scenario = chosenScenarioRef.current;
    const [cond, live, st] = await Promise.all([
      api.getConditions(scenario),
      api.getNetworkLive(scenario),
      api.getStats(),
    ]);
    // Ignore the answer if the viewer picked another scenario meanwhile.
    if (chosenScenarioRef.current !== scenario) return;
    setConditions(cond);
    setLiveNetwork(live);
    setStats(st);
  }, []);

  const refreshData = useCallback(async () => {
    try {
      await refreshLive();
    } catch {
      // Backend might still be booting up.
    }
  }, [refreshLive]);

  // Load initial graph + conditions + subscribe to real-time SSE updates.
  // The full network is large, so it is only fetched again when routes themselves change.
  useEffect(() => {
    if (!needsNetwork) return;
    // A sleeping server can refuse the first requests, so keep asking until it answers.
    let retry: number | undefined;
    let stopped = false;
    const loadAll = async () => {
      refreshData();
      if (!(await refreshNetwork()) && !stopped) retry = window.setTimeout(loadAll, 4000);
    };
    loadAll();
    const unsub = api.subscribeEvents((eventType) => {
      if (eventType === 'network_updated' || eventType === 'reconnected') refreshNetwork();
      refreshData();
    });
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      unsub();
    };
  }, [needsNetwork, refreshNetwork, refreshData]);

  // Request live GPS only when user enters the planner.
  const requestGps = useCallback((isAuto = false) => {
    if (!navigator.geolocation) {
      setGpsStatus('fallback');
      if (!isAuto) showToast('This device does not share its location. Type your start.');
      return;
    }
    setGpsStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        const inKolkata =
          latitude >= 22.25 && latitude <= 23.07 && longitude >= 87.94 && longitude <= 88.86;
        if (inKolkata) {
          // Never overwrite a start stop the user already chose (e.g. from "Plan This Trip").
          if (!isAuto || originRef.current === DEFAULT_ORIGIN) {
            setOrigin({
              name: 'Your live location',
              lat: latitude,
              lng: longitude,
              source: 'gps',
            });
            setRecenterSignal((n) => n + 1);
          }
          setGpsAccuracyMeters(Number.isFinite(accuracy) ? accuracy : null);
          setGpsStatus('ready');
        } else {
          setGpsAccuracyMeters(null);
          setGpsStatus('fallback');
          showToast('Outside Kolkata coverage — defaulted start to Esplanade');
        }
      },
      (err) => {
        setGpsStatus('fallback');
        // The automatic attempt fails quietly; a tap on the button deserves an answer.
        if (isAuto) return;
        showToast(
          err.code === err.PERMISSION_DENIED
            ? 'Location is blocked. Allow it in settings or type your start.'
            : 'Could not find your location. Try again or type your start.'
        );
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
    );
  }, [showToast]);

  useEffect(() => {
    if (page === 'planner' && gpsStatus === 'locating') {
      requestGps(true);
    }
  }, [page, gpsStatus, requestGps]);

  const activeScenario = conditions?.scenario;
  const compute = useCallback(async () => {
    routeAbortRef.current?.abort();
    const reqId = ++routeReqIdRef.current;

    if (!origin || !destination) {
      shownRequestRef.current = null;
      setRoutes([]);
      setSelectedRouteId(null);
      setSnappedInfo(null);
      setRouteError(null);
      setLoadingRoutes(false);
      return;
    }
    const ctrl = new AbortController();
    routeAbortRef.current = ctrl;
    const requestKey = JSON.stringify([
      origin,
      destination,
      objective,
      luggage,
      preferAc,
      departAt,
      dayOfWeek,
      chosenScenarioRef.current ?? null,
    ]);
    // Only live conditions changed: update the routes in place instead of hiding them.
    const isRefresh = shownRequestRef.current === requestKey;
    if (!isRefresh) {
      shownRequestRef.current = null;
      setLoadingRoutes(true);
      setRouteError(null);
    }
    try {
      const res = await api.computeRoutes(
        {
          origin: { lat: origin.lat, lng: origin.lng },
          destination: { lat: destination.lat, lng: destination.lng },
          originName: origin.name,
          destinationName: destination.name,
          preferredObjective: objective,
          avoidModes: [],
          luggage,
          preferAc,
          ...(departAt ? { departAt } : {}),
          ...(dayOfWeek !== null ? { dayOfWeek } : {}),
          ...(activeScenario ? { scenario: activeScenario } : {}),
        },
        ctrl.signal
      );
      if (ctrl.signal.aborted || routeReqIdRef.current !== reqId) return;
      const prevRoutes = routesRef.current;
      const nextRoutes = isRefresh ? keepRouteIds(res.routes, prevRoutes) : res.routes;
      const selectionKept =
        isRefresh && nextRoutes.some((r) => r.id === selectedRouteIdRef.current);
      shownRequestRef.current = requestKey;
      setRoutes(nextRoutes);
      if (!selectionKept) setHighlightedLegIndex(null);
      if (!isRefresh && nextRoutes.length > 0) {
        addRecentTrip(origin, destination);
        setRecentTripsVersion((v) => v + 1);
      }
      if (res.departAtIst && res.dayOfWeek !== undefined) {
        setLastDepartInfo({ departAtIst: res.departAtIst, dayOfWeek: res.dayOfWeek });
      }
      setSnappedInfo({
        origin: res.originSnappedCount,
        destination: res.destinationSnappedCount,
      });
      setSelectedRouteId((prev) => {
        if (prev && nextRoutes.some((r) => r.id === prev)) return prev;
        // Backend generates a fresh UUID per request; preserve selection by matching legs on refresh.
        if (prev) {
          const prevOpt = prevRoutes.find((r) => r.id === prev);
          if (prevOpt) {
            const sig = routeLegSignature(prevOpt);
            const matched = nextRoutes.find((r) => routeLegSignature(r) === sig);
            if (matched) return matched.id;
          }
        }
        return nextRoutes[0]?.id ?? null;
      });
    } catch (err) {
      if (ctrl.signal.aborted || routeReqIdRef.current !== reqId) return;
      // The routes on screen still belong to this trip, so a failed refresh leaves them alone.
      if (isRefresh) return;
      setRoutes([]);
      setSelectedRouteId(null);
      setSnappedInfo(null);
      setHighlightedLegIndex(null);
      setRouteError(friendlyError(err));
    } finally {
      if (routeReqIdRef.current === reqId) setLoadingRoutes(false);
    }
  }, [origin, destination, objective, luggage, preferAc, departAt, dayOfWeek, activeScenario]);

  useEffect(() => {
    compute();
  }, [
    compute,
    conditions?.activeReports.length,
    conditions?.congestedEdgesCount,
    conditions?.suspendedEdgesCount,
    conditions?.divertedEdgesCount,
  ]);

  const handleMapPick = useCallback((pt: LatLng) => {
    if (pickMode === 'origin') {
      setOrigin({
        name: `Pinned start (${pt.lat.toFixed(3)}, ${pt.lng.toFixed(3)})`,
        lat: pt.lat,
        lng: pt.lng,
        source: 'map',
      });
    } else if (pickMode === 'destination') {
      setDestination({
        name: `Pinned destination (${pt.lat.toFixed(3)}, ${pt.lng.toFixed(3)})`,
        lat: pt.lat,
        lng: pt.lng,
        source: 'map',
      });
    } else if (pickMode === 'report') {
      setPickedReportCoords(pt);
    }
    setPickMode(null);
  }, [pickMode]);

  const handleNodeClick = useCallback((node: TransitNode) => {
    setDestination({
      name: node.name,
      lat: node.lat,
      lng: node.lng,
      source: 'node',
      nodeId: node.id,
    });
    showToast(`Destination set to ${node.name}`);
  }, [showToast]);

  const handleSwap = useCallback(() => {
    setOrigin(destination);
    setDestination(origin);
  }, [origin, destination]);

  async function handleSelectScenario(scenario: TrafficScenario) {
    const previous = chosenScenarioRef.current;
    chosenScenarioRef.current = scenario;
    setBusyScenario(true);
    try {
      await refreshLive();
      showToast('Your routes now use this traffic scenario');
    } catch {
      chosenScenarioRef.current = previous;
      showToast('Failed to update traffic scenario');
    } finally {
      setBusyScenario(false);
    }
  }

  async function handleCreateReport(payload: CreateReportRequest) {
    const res = await api.createReport(payload);
    await refreshData();
    if (res.merged) {
      showToast('Merged with existing nearby report (+1 confirmation)');
    } else if (res.nearScene && res.weatherConfirmed) {
      showToast('Report submitted — verified on scene & by rain data');
    } else if (res.nearScene) {
      showToast('Report submitted — verified on scene');
    } else if (res.weatherConfirmed) {
      showToast('Report submitted — rain confirmed via Open-Meteo');
    } else {
      showToast('Report submitted — routes updated live');
    }
  }

  async function handleUpvote(report: TransitReport) {
    try {
      await api.upvoteReport(report.id);
      await refreshData();
      showToast('Report confirmed');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Already voted on this report');
    }
  }

  async function handleResolve(report: TransitReport) {
    try {
      await api.resolveReport(report.id);
      await refreshData();
      showToast('Marked as clear');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Already voted on this report');
    }
  }

  return {
    network,
    slowNetwork,
    conditions,
    origin,
    setOrigin,
    destination,
    setDestination,
    gpsStatus,
    gpsAccuracyMeters,
    objective,
    setObjective,
    luggage,
    setLuggage,
    preferAc,
    setPreferAc,
    departAt,
    setDepartAt,
    dayOfWeek,
    setDayOfWeek,
    lastDepartInfo,
    sheetObstructsTop,
    setSheetObstructsTop,
    highlightedLegIndex,
    setHighlightedLegIndex,
    mobileSheetBottomRatio,
    setMobileSheetBottomRatio,
    sheetFitKey,
    setSheetFitKey,
    recenterSignal,
    setRecenterSignal,
    recentTripsVersion,
    routes,
    selectedRouteId,
    setSelectedRouteId,
    snappedInfo,
    loadingRoutes,
    routeError,
    retryRoutes: compute,
    visibleModes,
    setVisibleModes,
    showIncidents,
    setShowIncidents,
    layersOpen,
    setLayersOpen,
    conditionsOpen,
    setConditionsOpen,
    busyScenario,
    reportDraft,
    setReportDraft,
    pickedReportCoords,
    setPickedReportCoords,
    pickMode,
    setPickMode,
    toast,
    navigate,
    requestGps,
    handleMapPick,
    handleNodeClick,
    handleSwap,
    handleSelectScenario,
    handleCreateReport,
    handleUpvote,
    handleResolve,
    page,
    stats,
  };
}

const AppStateContext = createContext<ReturnType<typeof useAppStateValue> | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  return <AppStateContext.Provider value={useAppStateValue()}>{children}</AppStateContext.Provider>;
}

export function useAppState() {
  const state = useContext(AppStateContext);
  if (!state) throw new Error('useAppState needs an AppStateProvider above it');
  return state;
}
