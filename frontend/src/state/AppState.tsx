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
import { api } from '../lib/api';
import { applyLiveNetwork } from '../lib/liveNetwork';
import { pageFromLegacyHash, pageFromPath, pathFor } from '../lib/pages';
import { addRecentTrip } from '../lib/storage';

const DEFAULT_ORIGIN: PlacePoint = {
  name: 'Esplanade Metro',
  lat: 22.5653,
  lng: 88.3518,
  source: 'node',
  nodeId: 'm_blue_esplanade',
};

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
  const slowNetwork = useSlowLoading(!network);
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
    const req = already ? api.getStats() : api.recordVisit();
    req
      .then((s) => {
        setStats(s);
        if (!already) sessionStorage.setItem(key, '1');
      })
      .catch(() => {
        // Backend may still be booting.
      });
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const refreshNetwork = useCallback(async () => {
    try {
      setBaseNetwork(await api.getNetwork());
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
  }, [refreshNetwork, refreshData]);

  // Request live GPS only when user enters the planner.
  const requestGps = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsStatus('fallback');
      return;
    }
    setGpsStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        const inKolkata =
          latitude >= 22.3 && latitude <= 22.8 && longitude >= 88.15 && longitude <= 88.6;
        if (inKolkata) {
          setOrigin({
            name: 'Your live location',
            lat: latitude,
            lng: longitude,
            source: 'gps',
          });
          setGpsAccuracyMeters(Number.isFinite(accuracy) ? accuracy : null);
          setGpsStatus('ready');
          setRecenterSignal((n) => n + 1);
        } else {
          setGpsAccuracyMeters(null);
          setGpsStatus('fallback');
          showToast('Outside Kolkata coverage — defaulted start to Esplanade');
        }
      },
      () => {
        setGpsStatus('fallback');
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 }
    );
  }, [showToast]);

  useEffect(() => {
    if (page === 'planner' && gpsStatus === 'locating') {
      requestGps();
    }
  }, [page, gpsStatus, requestGps]);

  const activeScenario = conditions?.scenario;
  const compute = useCallback(async () => {
    if (!origin || !destination) {
      setRoutes([]);
      setSelectedRouteId(null);
      return;
    }
    setLoadingRoutes(true);
    setRouteError(null);
    try {
      const res = await api.computeRoutes({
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
      });
      setRoutes(res.routes);
      setHighlightedLegIndex(null);
      if (res.routes.length > 0) {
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
      setSelectedRouteId((prev) =>
        prev && res.routes.some((r) => r.id === prev) ? prev : res.routes[0]?.id ?? null
      );
    } catch (err) {
      setRouteError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the routing backend. Make sure the Rust server is running.'
      );
    } finally {
      setLoadingRoutes(false);
    }
  }, [origin, destination, objective, luggage, preferAc, departAt, dayOfWeek, activeScenario]);

  useEffect(() => {
    compute();
  }, [
    compute,
    conditions?.activeReports.length,
    conditions?.congestedEdgesCount,
    conditions?.suspendedEdgesCount,
  ]);

  function handleMapPick(pt: LatLng) {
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
  }

  function handleNodeClick(node: TransitNode) {
    setDestination({
      name: node.name,
      lat: node.lat,
      lng: node.lng,
      source: 'node',
      nodeId: node.id,
    });
    showToast(`Destination set to ${node.name}`);
  }

  function handleSwap() {
    if (!origin && !destination) return;
    setOrigin(destination);
    setDestination(origin);
  }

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
