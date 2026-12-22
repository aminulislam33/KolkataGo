import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertTriangle, Layers, LocateFixed, MapPin, X } from 'lucide-react';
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
} from './types/transit';
import { api } from './lib/api';
import { MODE_META } from './lib/format';
import { applyLiveNetwork } from './lib/liveNetwork';
import { MapCanvas } from './components/MapCanvas';
import { SearchPanel } from './components/SearchPanel';
import { ConditionsDrawer } from './components/ConditionsDrawer';
import { ReportModal, type ReportDraft } from './components/ReportModal';
import { MapLoadingPill, useSlowLoading } from './components/Loading';
import { SiteHeader } from './components/SiteHeader';
import { addRecentTrip } from './lib/storage';
import { HomePage } from './components/HomePage';
import { AboutPage, ContactPage, DataCredibilityPage } from './components/InfoPages';
import { FeaturesPage, PrivacyPage, RulesPage, TermsPage } from './components/LegalPages';
import { SupportPage } from './components/SupportPage';
import { SiteFooter } from './components/SiteFooter';
import { RoutesDirectoryPage } from './components/RoutesDirectoryPage';
import { ContributePage } from './components/ContributePage';
import { AdminPage } from './components/AdminPage';

const DEFAULT_ORIGIN: PlacePoint = {
  name: 'Esplanade Metro',
  lat: 22.5653,
  lng: 88.3518,
  source: 'node',
  nodeId: 'm_blue_esplanade',
};

const INITIAL_DRAFT: ReportDraft = {
  edgeIds: [],
  routeId: null,
  routeName: 'Park Circus / AJC Bose Rd',
  corridor: 'Central Kolkata',
  lat: 22.5432,
  lng: 88.366,
};

function parseHashPage(): AppPage {
  const h = window.location.hash.replace('#', '').toLowerCase();
  if (h === 'planner' || h === 'app') return 'planner';
  if (h === 'routes' || h === 'buses' || h === 'bus') return 'routes';
  if (h === 'metro') return 'metro';
  if (h === 'contribute' || h === 'add' || h === 'review') return 'contribute';
  if (h === 'about') return 'about';
  if (h === 'data') return 'data';
  if (h === 'contact') return 'contact';
  if (h === 'features') return 'features';
  if (h === 'rules') return 'rules';
  if (h === 'privacy') return 'privacy';
  if (h === 'terms' || h === 'legal') return 'terms';
  if (h === 'support') return 'support';
  if (h === 'admin') return 'admin';
  return 'home';
}

export default function App() {
  const [page, setPage] = useState<AppPage>(parseHashPage);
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

  const navigate = useCallback((next: AppPage) => {
    setPage(next);
    window.location.hash = next === 'home' ? '' : `#${next}`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onHash = () => setPage(parseHashPage());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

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

  // Informational & landing pages (clean scrollable layout)
  if (page !== 'planner') {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
        <SiteHeader activePage={page} onNavigate={navigate} />
        <div className="flex-1">
          {page === 'home' && <HomePage stats={stats} onNavigate={navigate} />}
          {(page === 'routes' || page === 'metro') && (
            <RoutesDirectoryPage
              network={network}
              slowNetwork={slowNetwork}
              initialMode={page === 'metro' ? 'metro' : 'bus'}
              onPlanRoute={(from, to) => {
                setOrigin(from);
                setDestination(to);
                navigate('planner');
              }}
              onOpenPlanner={() => navigate('planner')}
              onOpenContribute={() => navigate('contribute')}
            />
          )}
          {page === 'contribute' && (
            <ContributePage
              network={network}
              onOpenRoutes={() => navigate('routes')}
            />
          )}
          {page === 'admin' && <AdminPage network={network} />}
          {page === 'about' && <AboutPage stats={stats} onNavigate={navigate} />}
          {page === 'data' && <DataCredibilityPage stats={stats} onNavigate={navigate} />}
          {page === 'contact' && <ContactPage stats={stats} onNavigate={navigate} />}
          {page === 'features' && <FeaturesPage onNavigate={navigate} />}
          {page === 'rules' && <RulesPage onNavigate={navigate} />}
          {page === 'privacy' && <PrivacyPage onNavigate={navigate} />}
          {page === 'terms' && <TermsPage onNavigate={navigate} />}
          {page === 'support' && <SupportPage onNavigate={navigate} />}
        </div>
        <SiteFooter stats={stats} onNavigate={navigate} />
      </div>
    );
  }

  const activeScenarioLabel = conditions?.scenarioLabel ?? 'Live Traffic';
  const activeReportsCount = conditions?.activeReports.length ?? 0;

  return (
    <div className="relative w-full h-[100dvh] overflow-hidden bg-slate-100">
      <MapCanvas
        network={network}
        origin={origin}
        gpsAccuracyMeters={gpsAccuracyMeters}
        destination={destination}
        routes={routes}
        selectedRouteId={selectedRouteId}
        highlightedLegIndex={highlightedLegIndex}
        mobileSheetBottomRatio={mobileSheetBottomRatio}
        sheetFitKey={sheetFitKey}
        recenterSignal={recenterSignal}
        reports={conditions?.activeReports ?? []}
        visibleModes={visibleModes}
        showIncidents={showIncidents}
        pickMode={pickMode}
        onMapPick={handleMapPick}
        onNodeClick={handleNodeClick}
        onReportClick={() => setConditionsOpen(true)}
      />

      <SearchPanel
        origin={origin}
        destination={destination}
        gpsStatus={gpsStatus}
        objective={objective}
        luggage={luggage}
        preferAc={preferAc}
        departAt={departAt}
        dayOfWeek={dayOfWeek}
        lastDepartInfo={lastDepartInfo}
        routes={routes}
        selectedRouteId={selectedRouteId}
        highlightedLegIndex={highlightedLegIndex}
        recentTripsVersion={recentTripsVersion}
        snappedInfo={snappedInfo}
        loadingRoutes={loadingRoutes}
        routeError={routeError}
        pickMode={pickMode}
        onUseGps={requestGps}
        onSetOrigin={setOrigin}
        onSetDestination={setDestination}
        onSelectTrip={(orig, dest) => {
          setOrigin(orig);
          setDestination(dest);
        }}
        onSwap={handleSwap}
        onObjectiveChange={setObjective}
        onToggleLuggage={() => setLuggage((v) => !v)}
        onTogglePreferAc={() => setPreferAc((v) => !v)}
        onDepartChange={(time, day) => {
          setDepartAt(time);
          setDayOfWeek(day);
        }}
        onSheetObstructTop={(obstructed) => {
          setSheetObstructsTop(obstructed);
          if (obstructed) setLayersOpen(false);
        }}
        onSheetLayoutChange={(ratio, refit) => {
          setMobileSheetBottomRatio(ratio);
          if (refit) setSheetFitKey((k) => k + 1);
        }}
        onHighlightLeg={setHighlightedLegIndex}
        onSelectRoute={setSelectedRouteId}
        onStartPickMode={(mode) => setPickMode((cur) => (cur === mode ? null : mode))}
        onReportLeg={(draft) => {
          setPickedReportCoords(null);
          setReportDraft(draft);
        }}
        onBackHome={() => navigate('home')}
        onOpenRoutes={(mode) => navigate(mode === 'metro' ? 'metro' : 'routes')}
      />

      <div
        className={`fixed top-3 left-3 right-3 md:left-auto md:top-4 md:right-4 z-30 flex items-center justify-end gap-1.5 md:gap-2 pointer-events-none transition-all duration-200 ${
          sheetObstructsTop
            ? 'opacity-0 -translate-y-2 md:opacity-100 md:translate-y-0'
            : 'opacity-100 translate-y-0'
        }`}
      >
        <div className={`relative ${sheetObstructsTop ? 'pointer-events-none md:pointer-events-auto' : 'pointer-events-auto'}`}>
          <button
            onClick={() => setLayersOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/95 backdrop-blur-md border border-slate-200 px-3 md:px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-card hover:bg-slate-50 transition"
          >
            <Layers className="w-3.5 h-3.5 text-slate-500" />
            Layers
          </button>

          {layersOpen && (
            <div className="absolute right-0 mt-2 w-52 rounded-2xl bg-white border border-slate-200 shadow-float p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Transit Layers
                </span>
                <button
                  onClick={() => setLayersOpen(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {(['metro', 'rail', 'bus', 'auto'] as TransportMode[]).map((mode) => (
                <label
                  key={mode}
                  className="flex items-center justify-between cursor-pointer text-xs text-slate-700 py-0.5"
                >
                  <span className="flex items-center gap-2 font-medium">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: MODE_META[mode].color }}
                    />
                    {MODE_META[mode].label}
                  </span>
                  <input
                    type="checkbox"
                    checked={visibleModes[mode]}
                    onChange={() =>
                      setVisibleModes((prev) => ({ ...prev, [mode]: !prev[mode] }))
                    }
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                </label>
              ))}
              <div className="border-t border-slate-100 pt-2">
                <label className="flex items-center justify-between cursor-pointer text-xs text-slate-700">
                  <span className="flex items-center gap-2 font-medium">
                    <AlertTriangle className="w-3 h-3 text-amber-500" />
                    Incident Pins
                  </span>
                  <input
                    type="checkbox"
                    checked={showIncidents}
                    onChange={() => setShowIncidents((v) => !v)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        <button
          onClick={() => setConditionsOpen((v) => !v)}
          className={`${sheetObstructsTop ? 'pointer-events-none md:pointer-events-auto' : 'pointer-events-auto'} inline-flex items-center gap-1.5 md:gap-2 rounded-full border px-3 md:px-3.5 py-2 text-xs font-semibold shadow-card backdrop-blur-md transition ${
            conditions?.scenario === 'heavy_monsoon'
              ? 'bg-sky-600 text-white border-sky-600'
              : conditions?.scenario === 'office_peak'
              ? 'bg-amber-500 text-white border-amber-500'
              : 'bg-white/95 text-slate-800 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{activeScenarioLabel}</span>
          {activeReportsCount > 0 && (
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                conditions?.scenario === 'heavy_monsoon' || conditions?.scenario === 'office_peak'
                  ? 'bg-white text-slate-900'
                  : 'bg-rose-500 text-white'
              }`}
            >
              {activeReportsCount}
            </span>
          )}
        </button>

        <button
          onClick={() => {
            setPickedReportCoords(null);
            setReportDraft(INITIAL_DRAFT);
          }}
          className={`${sheetObstructsTop ? 'pointer-events-none md:pointer-events-auto' : 'pointer-events-auto'} inline-flex items-center gap-1.5 rounded-full bg-slate-900 text-white px-3 md:px-3.5 py-2 text-xs font-semibold shadow-card hover:bg-slate-800 transition`}
        >
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
          Report
        </button>
      </div>

      {/* Floating GPS Recenter button (bottom-right above zoom controls on desktop, above sheet on mobile) */}
      <button
        type="button"
        onClick={() => {
          if (origin?.source === 'gps') {
            setRecenterSignal((n) => n + 1);
          } else {
            requestGps();
          }
        }}
        title={origin?.source === 'gps' ? 'Center on your live location' : 'Locate me with GPS'}
        aria-label="Center on live GPS location"
        className={`fixed right-4 md:bottom-[112px] z-20 w-10 h-10 rounded-xl bg-white/95 backdrop-blur-md border border-slate-200 shadow-card flex items-center justify-center text-slate-700 hover:text-[#004B8D] hover:bg-white transition-all max-md:bottom-[var(--gps-btn-bottom)] ${
          sheetObstructsTop ? 'opacity-0 pointer-events-none md:opacity-100 md:pointer-events-auto' : 'opacity-100'
        }`}
        style={{ ['--gps-btn-bottom' as string]: `calc(${Math.round(mobileSheetBottomRatio * 100)}dvh + 12px)` }}
      >
        <LocateFixed className={`w-4 h-4 ${origin?.source === 'gps' ? 'text-blue-600' : 'text-slate-600'}`} />
      </button>

      {!network && !pickMode && (
        <div
          className={`fixed top-16 md:top-20 left-1/2 md:left-[calc(50%+210px)] -translate-x-1/2 z-20 pointer-events-none ${
            sheetObstructsTop ? 'max-md:hidden' : ''
          }`}
        >
          <MapLoadingPill slow={slowNetwork} />
        </div>
      )}

      {pickMode && (
        <div className="fixed top-16 md:top-20 left-1/2 -translate-x-1/2 z-40 w-[calc(100vw-2rem)] max-w-sm flex items-center justify-between md:justify-center gap-2 rounded-full bg-slate-900 text-white px-4 py-2 text-xs font-semibold shadow-float">
          <MapPin className="w-3.5 h-3.5 text-amber-400" />
          Click anywhere on the map to set{' '}
          {pickMode === 'origin'
            ? 'start'
            : pickMode === 'destination'
            ? 'destination'
            : 'issue location'}
          <button
            onClick={() => setPickMode(null)}
            className="ml-1 rounded-full bg-white/15 hover:bg-white/25 p-1 transition"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 rounded-full bg-slate-900/95 text-white px-4 py-2 text-xs font-medium shadow-float">
          {toast}
        </div>
      )}

      {conditionsOpen && (
        <ConditionsDrawer
          conditions={conditions}
          busyScenario={busyScenario}
          onClose={() => setConditionsOpen(false)}
          onSelectScenario={handleSelectScenario}
          onUpvote={handleUpvote}
          onResolve={handleResolve}
          onOpenReportModal={() => {
            setPickedReportCoords(null);
            setReportDraft(INITIAL_DRAFT);
          }}
        />
      )}

      {reportDraft && pickMode !== 'report' && (
        <ReportModal
          draft={reportDraft}
          pickedCoords={pickedReportCoords}
          onClose={() => {
            setReportDraft(null);
            setPickedReportCoords(null);
          }}
          onRequestMapPick={() => setPickMode('report')}
          onSubmit={handleCreateReport}
        />
      )}
    </div>
  );
}
