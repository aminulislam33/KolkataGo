import { useCallback, useMemo } from 'react';
import { Activity, AlertTriangle, Layers, LocateFixed, MapPin, X } from 'lucide-react';
import type { TransportMode } from '../types/transit';
import { MODE_META } from '../lib/format';
import { shortListRoutes } from '../lib/topRoutes';
import { useAppState } from '../state/AppState';
import { ConditionsDrawer } from './ConditionsDrawer';
import { MapLoadingPill } from './Loading';
import { MapCanvas } from './MapCanvas';
import { ReportModal, type ReportDraft } from './ReportModal';
import { SearchPanel } from './SearchPanel';

const INITIAL_DRAFT: ReportDraft = {
  edgeIds: [],
  routeId: null,
  routeName: 'Park Circus / AJC Bose Rd',
  corridor: 'Central Kolkata',
  lat: 22.5432,
  lng: 88.366,
};

/** Reads the screen size and saved trips while rendering, so it only runs in the browser. */
export default function PlannerView() {
  const {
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
    retryRoutes,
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
  } = useAppState();

  // The map stays readable with the short list, even when the panel shows every route.
  const shortList = useMemo(
    () => shortListRoutes(routes, selectedRouteId),
    [routes, selectedRouteId]
  );

  const activeScenarioLabel = conditions?.scenarioLabel ?? 'Live Traffic';
  const activeReportsCount = conditions?.activeReports.length ?? 0;

  const handleReportClick = useCallback(() => setConditionsOpen(true), [setConditionsOpen]);
  const handleUseGps = useCallback(() => requestGps(false), [requestGps]);

  return (
    <div className="relative w-full h-[100dvh] overflow-hidden bg-slate-100">
      <MapCanvas
        network={network}
        origin={origin}
        gpsAccuracyMeters={gpsAccuracyMeters}
        destination={destination}
        routes={shortList}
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
        onReportClick={handleReportClick}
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
        shortList={shortList}
        selectedRouteId={selectedRouteId}
        highlightedLegIndex={highlightedLegIndex}
        recentTripsVersion={recentTripsVersion}
        snappedInfo={snappedInfo}
        networkNodes={network?.nodes}
        loadingRoutes={loadingRoutes}
        routeError={routeError}
        onRetryRoutes={retryRoutes}
        pickMode={pickMode}
        onUseGps={handleUseGps}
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
            className="inline-flex items-center gap-1.5 rounded-full bg-white/95 md:backdrop-blur-md border border-slate-200 px-3 md:px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-card hover:bg-slate-50 transition"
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
          className={`${sheetObstructsTop ? 'pointer-events-none md:pointer-events-auto' : 'pointer-events-auto'} inline-flex items-center gap-1.5 md:gap-2 rounded-full border px-3 md:px-3.5 py-2 text-xs font-semibold shadow-card md:backdrop-blur-md transition ${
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
        className={`fixed right-4 md:bottom-[112px] z-20 w-10 h-10 rounded-xl bg-white/95 md:backdrop-blur-md border border-slate-200 shadow-card flex items-center justify-center text-slate-700 hover:text-[#004B8D] hover:bg-white transition-all max-md:bottom-[var(--gps-btn-bottom)] ${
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
        <div
          role="status"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 w-max max-w-[calc(100vw-2rem)] text-center rounded-2xl bg-slate-900/95 text-white px-4 py-2 text-xs font-medium shadow-float"
        >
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
