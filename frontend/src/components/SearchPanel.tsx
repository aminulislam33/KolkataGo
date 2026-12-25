import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Bookmark,
  Clock,
  Crosshair,
  Footprints,
  GraduationCap,
  History,
  Home,
  Loader2,
  Luggage,
  MapPin,
  Plus,
  Search,
  Snowflake,
  Trash2,
  X,
} from 'lucide-react';
import type {
  PlacePoint,
  RouteObjective,
  RouteOption,
  TransitNode,
} from '../types/transit';
import { api } from '../lib/api';
import { searchKolkataPlaces, type GeocodedPlace } from '../lib/geocode';
import { findNearestNodes, looksLikeCoordinates, scoreNodeMatch, searchNodesLocally } from '../lib/searchMatch';
import {
  clearRecentTrips,
  loadRecentTrips,
  loadSavedPlaces,
  savePlaceSlot,
  type RecentTrip,
  type SavedPlacesMap,
  type SavedSlot,
} from '../lib/storage';
import { formatDistance, formatDuration, formatFare, MODE_META, NODE_TYPE_LABEL } from '../lib/format';
import { pickHighlights } from '../lib/topRoutes';
import { ItineraryDrawer } from './ItineraryDrawer';
import type { ReportDraft } from './ReportModal';

interface SearchPanelProps {
  origin: PlacePoint | null;
  destination: PlacePoint | null;
  gpsStatus: 'locating' | 'ready' | 'fallback';
  objective: RouteObjective;
  luggage: boolean;
  preferAc: boolean;
  departAt: string | null;
  dayOfWeek: number | null;
  lastDepartInfo: { departAtIst: string; dayOfWeek: number } | null;
  routes: RouteOption[];
  /** The best few of `routes`, shown until the visitor asks for the rest. */
  shortList: RouteOption[];
  selectedRouteId: string | null;
  highlightedLegIndex: number | null;
  recentTripsVersion?: number;
  snappedInfo: { origin: number; destination: number } | null;
  networkNodes?: TransitNode[];
  loadingRoutes: boolean;
  routeError: string | null;
  onRetryRoutes: () => void;
  pickMode: 'origin' | 'destination' | 'report' | null;
  onUseGps: () => void;
  onSetOrigin: (place: PlacePoint | null) => void;
  onSetDestination: (place: PlacePoint | null) => void;
  onSelectTrip?: (origin: PlacePoint, destination: PlacePoint) => void;
  onSwap: () => void;
  onObjectiveChange: (obj: RouteObjective) => void;
  onToggleLuggage: () => void;
  onTogglePreferAc: () => void;
  onDepartChange: (departAt: string | null, dayOfWeek: number | null) => void;
  onSheetObstructTop?: (obstructed: boolean) => void;
  onSheetLayoutChange?: (ratio: number, refit: boolean) => void;
  onHighlightLeg: (index: number | null) => void;
  onSelectRoute: (id: string | null) => void;
  onStartPickMode: (mode: 'origin' | 'destination') => void;
  onReportLeg: (draft: ReportDraft) => void;
  onBackHome: () => void;
  onOpenRoutes: (mode: 'bus' | 'metro') => void;
}

const OBJECTIVES: { id: RouteObjective; label: string }[] = [
  { id: 'fastest', label: 'Fastest' },
  { id: 'cheapest', label: 'Cheapest' },
  { id: 'shortest', label: 'Shortest' },
  { id: 'comfort', label: 'Comfort' },
];

const QUICK_DESTS: PlacePoint[] = [
  { name: 'Salt Lake Sector V Metro', lat: 22.580943, lng: 88.429087, source: 'node', nodeId: 'm_green_sectorv' },
  { name: 'Howrah Metro', lat: 22.583048, lng: 88.340728, source: 'node', nodeId: 'm_green_howrah' },
  { name: 'Jai Hind (Airport) Metro', lat: 22.647306, lng: 88.437303, source: 'node', nodeId: 'm_yellow_airport' },
  { name: 'Gariahat Crossing', lat: 22.5194, lng: 88.3652, source: 'node', nodeId: 'b_gariahat' },
  { name: 'Jadavpur 8B Bus Stand', lat: 22.4952, lng: 88.3712, source: 'node', nodeId: 'b_jadavpur8b' },
  { name: 'Park Street Metro', lat: 22.555159, lng: 88.350117, source: 'node', nodeId: 'm_blue_parkstreet' },
];

export function SearchPanel({
  origin,
  destination,
  gpsStatus,
  objective,
  luggage,
  preferAc,
  departAt,
  dayOfWeek,
  lastDepartInfo,
  routes,
  shortList,
  selectedRouteId,
  highlightedLegIndex,
  recentTripsVersion = 0,
  snappedInfo,
  networkNodes,
  loadingRoutes,
  routeError,
  onRetryRoutes,
  pickMode,
  onUseGps,
  onSetOrigin,
  onSetDestination,
  onSelectTrip,
  onSwap,
  onObjectiveChange,
  onToggleLuggage,
  onTogglePreferAc,
  onDepartChange,
  onSheetObstructTop,
  onSheetLayoutChange,
  onHighlightLeg,
  onSelectRoute,
  onStartPickMode,
  onReportLeg,
  onBackHome,
  onOpenRoutes,
}: SearchPanelProps) {
  const [activeField, setActiveField] = useState<'origin' | 'destination' | null>(null);
  const [originText, setOriginText] = useState('');
  const [destText, setDestText] = useState('');
  const [suggestions, setSuggestions] = useState<TransitNode[]>([]);
  const [placeSuggestions, setPlaceSuggestions] = useState<GeocodedPlace[]>([]);
  const [highlightIdx, setHighlightIdx] = useState<number>(-1);
  const [geocoding, setGeocoding] = useState(false);
  const [geocodeMsg, setGeocodeMsg] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'detail'>('list');
  const [showAllRoutes, setShowAllRoutes] = useState(false);
  const [timePickerOpen, setTimePickerOpen] = useState(false);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlacesMap>(() => loadSavedPlaces());
  const [recentTrips, setRecentTrips] = useState<RecentTrip[]>(() => loadRecentTrips());
  const [savingSlotMsg, setSavingSlotMsg] = useState<string | null>(null);
  const [sheetState, setSheetState] = useState<'peek' | 'half' | 'full'>('half');
  const [sheetHeightPx, setSheetHeightPx] = useState<number | null>(null);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const sheetRef = useRef<HTMLElement | null>(null);
  const autocompleteRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{
    y: number;
    height: number;
    maxH: number;
    scrollable: HTMLElement | null;
    committed: boolean;
    source: 'pointer' | 'touch';
  } | null>(null);
  const lastHeightRef = useRef<number | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const pendingTransformRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const sheetStateRef = useRef<'peek' | 'half' | 'full'>('half');
  sheetStateRef.current = sheetState;
  const sheetExpanded = sheetState !== 'peek';
  const searchTimerRef = useRef<number | null>(null);
  const geocodeAbortRef = useRef<AbortController | null>(null);
  const searchReqIdRef = useRef(0);
  const lastLoggedMissRef = useRef<string>('');
  const pickedInSessionRef = useRef(false);
  const lastTypedQueryRef = useRef<{ field: 'origin' | 'destination'; text: string; hadResults: boolean } | null>(null);

  const networkNodesRef = useRef(networkNodes);
  networkNodesRef.current = networkNodes;

  /** Stops come from the loaded network at once; the server is only asked until it is there. */
  async function findStops(q: string, limit: number): Promise<TransitNode[]> {
    const nodes = networkNodesRef.current;
    if (nodes && q) return searchNodesLocally(nodes, q, limit);
    return api.searchNodes(q, limit);
  }

  const isIdleEmpty = !destination && !loadingRoutes && routes.length === 0;

  // A new trip starts with the short list again.
  useEffect(() => {
    setShowAllRoutes(false);
  }, [origin, destination]);

  useEffect(() => {
    setRecentTrips(loadRecentTrips());
  }, [recentTripsVersion]);

  // Reset leg highlight whenever route changes or returning to list view.
  useEffect(() => {
    if (viewMode === 'list') {
      onHighlightLeg(null);
    }
  }, [viewMode, selectedRouteId, onHighlightLeg]);

  // Reset keyboard highlight whenever autocomplete options change.
  useEffect(() => {
    setHighlightIdx(-1);
  }, [activeField, placeSuggestions.length, suggestions.length]);

  useEffect(() => {
    if (highlightIdx < 0 || !autocompleteRef.current) return;
    const el = autocompleteRef.current.querySelector(`[data-ac-idx="${highlightIdx}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx]);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!onSheetObstructTop) return;
    if (!isMobile) {
      onSheetObstructTop(false);
      return;
    }
    const obstructed =
      sheetHeightPx !== null
        ? sheetHeightPx > window.innerHeight * 0.72
        : sheetState === 'full';
    onSheetObstructTop(obstructed);
  }, [isMobile, sheetHeightPx, sheetState, onSheetObstructTop]);

  function applySheetPreset(preset: 'peek' | 'half' | 'full') {
    lastHeightRef.current = null;
    const el = sheetRef.current;
    if (el) {
      el.style.transform = '';
      el.style.willChange = '';
      el.style.height = '';
      el.style.maxHeight = '';
      el.style.transition = '';
    }
    setSheetHeightPx(null);
    setSheetState(preset);
    if (onSheetLayoutChange && isMobile) {
      const ratio = preset === 'peek' ? 0.22 : preset === 'full' ? 0.85 : isIdleEmpty ? 0.44 : 0.54;
      onSheetLayoutChange(ratio, true);
    }
  }

  // Promote the sheet to a GPU compositor layer once when a drag starts, then slide strictly
  // with transform: translate3d(0, Ypx, 0) — zero React re-renders and zero layout reflows per frame.
  function beginSheetDragVisual(el: HTMLElement, startHeight: number, maxH: number) {
    el.style.transition = 'none';
    el.style.willChange = 'transform';
    el.style.height = `${maxH}px`;
    el.style.maxHeight = `${maxH}px`;
    el.style.transform = `translate3d(0, ${Math.max(0, maxH - startHeight)}px, 0)`;
    lastHeightRef.current = startHeight;
  }

  function scheduleSheetTransform(el: HTMLElement, nextH: number, maxH: number) {
    lastHeightRef.current = nextH;
    pendingTransformRef.current = Math.max(0, maxH - nextH);
    if (dragRafRef.current !== null) return;
    dragRafRef.current = window.requestAnimationFrame(() => {
      dragRafRef.current = null;
      const offsetY = pendingTransformRef.current;
      if (offsetY !== null) {
        el.style.transform = `translate3d(0, ${offsetY}px, 0)`;
      }
    });
  }

  function finishSheetDrag() {
    if (dragRafRef.current !== null) {
      window.cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    pendingTransformRef.current = null;
    const wasCommitted = dragStartRef.current?.committed ?? false;
    const finalHeight = lastHeightRef.current;
    const maxH = dragStartRef.current?.maxH ?? Math.round(window.innerHeight * 0.9);
    dragStartRef.current = null;

    if (!wasCommitted) return;

    suppressClickRef.current = true;
    window.setTimeout(() => {
      suppressClickRef.current = false;
    }, 250);

    const el = sheetRef.current;
    if (finalHeight !== null) {
      if (el) {
        el.style.transition = 'none';
        el.style.transform = '';
        el.style.willChange = '';
        el.style.height = `${finalHeight}px`;
        el.style.maxHeight = `${maxH}px`;
        // Restore preset transition on the next frame so Map/Split/Full taps still animate smoothly.
        window.requestAnimationFrame(() => {
          el.style.transition = '';
        });
      }
      const ratio = finalHeight / window.innerHeight;
      setSheetHeightPx(finalHeight);
      if (finalHeight < 210) setSheetState('peek');
      else if (ratio > 0.72) setSheetState('full');
      else setSheetState('half');
      if (onSheetLayoutChange && isMobile) {
        onSheetLayoutChange(ratio, true);
      }
    } else if (el) {
      el.style.transform = '';
      el.style.willChange = '';
      el.style.transition = '';
    }
  }

  function shouldIgnoreSheetDragTarget(target: EventTarget | null, fromHandle: boolean): boolean {
    if (!(target instanceof Element)) return true;
    // On the handle bar, never drag off the Map / Split / Full buttons.
    if (fromHandle) return Boolean(target.closest('button'));
    // Elsewhere on the card, let inputs keep focus/caret editing; buttons & route cards
    // stay clickable for taps (< 6px) and become draggable once moved vertically (>= 6px).
    return Boolean(target.closest('input, select, textarea'));
  }

  function canClaimScrollableDrag(scrollable: HTMLElement | null, deltaY: number, startHeight: number): boolean {
    if (!scrollable) return true;
    const fullThreshold = Math.round(window.innerHeight * 0.82);
    // Dragging up: expand the sheet from anywhere while it isn't already at full height.
    if (deltaY > 0) return startHeight < fullThreshold && sheetStateRef.current !== 'full';
    // Dragging down: collapse only when the inner list is already scrolled to the top.
    if (deltaY < 0) return scrollable.scrollTop <= 0;
    return false;
  }

  // Handle touch dragging anywhere on the mobile card (non-passive so we can prevent
  // browser pull-to-refresh / inner scroll jitter once the drag claims the sheet).
  useEffect(() => {
    if (!isMobile) return;
    const el = sheetRef.current;
    if (!el) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const target = e.target;
      if (target instanceof Element && target.closest('[data-sheet-handle]')) return;
      if (shouldIgnoreSheetDragTarget(target, false)) return;
      const rect = el.getBoundingClientRect();
      const scrollable = target instanceof Element ? (target.closest('.overflow-y-auto') as HTMLElement | null) : null;
      dragStartRef.current = {
        y: e.touches[0].clientY,
        height: rect.height,
        maxH: Math.round(window.innerHeight * 0.9),
        scrollable,
        committed: false,
        source: 'touch',
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      const drag = dragStartRef.current;
      if (!drag || drag.source !== 'touch' || e.touches.length !== 1) return;
      const deltaY = drag.y - e.touches[0].clientY;
      if (!drag.committed) {
        if (Math.abs(deltaY) < 6) return;
        if (!canClaimScrollableDrag(drag.scrollable, deltaY, drag.height)) {
          dragStartRef.current = null;
          return;
        }
        drag.committed = true;
        beginSheetDragVisual(el, drag.height, drag.maxH);
      }
      if (e.cancelable) e.preventDefault();
      const minH = 140;
      scheduleSheetTransform(el, Math.max(minH, Math.min(drag.maxH, Math.round(drag.height + deltaY))), drag.maxH);
    };

    const onTouchEnd = () => {
      if (dragStartRef.current?.source === 'touch') finishSheetDrag();
    };

    const onClickCapture = (e: MouseEvent) => {
      if (!suppressClickRef.current) return;
      suppressClickRef.current = false;
      e.preventDefault();
      e.stopPropagation();
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    el.addEventListener('click', onClickCapture, true);
    return () => {
      if (dragRafRef.current !== null) {
        window.cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('click', onClickCapture, true);
    };
  }, [isMobile]);

  function handleSheetPointerDown(e: React.PointerEvent<HTMLElement>, fromHandle: boolean) {
    if (!isMobile) return;
    // Real touch events outside the handle are handled by the non-passive touch listeners above.
    if (!fromHandle && e.pointerType === 'touch') return;
    if (shouldIgnoreSheetDragTarget(e.target, fromHandle)) return;
    const el = sheetRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const maxH = Math.round(window.innerHeight * 0.9);
    const scrollable = !fromHandle && e.target instanceof Element
      ? (e.target.closest('.overflow-y-auto') as HTMLElement | null)
      : null;
    if (fromHandle) {
      e.currentTarget.setPointerCapture(e.pointerId);
      beginSheetDragVisual(el, rect.height, maxH);
    }
    dragStartRef.current = {
      y: e.clientY,
      height: rect.height,
      maxH,
      scrollable,
      committed: fromHandle,
      source: 'pointer',
    };
  }

  function handleSheetPointerMove(e: React.PointerEvent<HTMLElement>) {
    const drag = dragStartRef.current;
    if (!drag || drag.source !== 'pointer') return;
    const el = sheetRef.current;
    if (!el) return;
    const deltaY = drag.y - e.clientY;
    if (!drag.committed) {
      if (Math.abs(deltaY) < 6) return;
      if (!canClaimScrollableDrag(drag.scrollable, deltaY, drag.height)) {
        dragStartRef.current = null;
        return;
      }
      drag.committed = true;
      beginSheetDragVisual(el, drag.height, drag.maxH);
    }
    const minH = 140;
    scheduleSheetTransform(el, Math.max(minH, Math.min(drag.maxH, Math.round(drag.height + deltaY))), drag.maxH);
  }

  function handleSheetPointerEnd(e: React.PointerEvent<HTMLElement>) {
    const drag = dragStartRef.current;
    if (!drag || drag.source !== 'pointer') return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    finishSheetDrag();
  }

  // Auto-collapse mobile sheet when picking a pin on the map so the map is unobstructed.
  useEffect(() => {
    if (pickMode === 'origin' || pickMode === 'destination') {
      applySheetPreset('peek');
    }
  }, [pickMode]);

  // Close autocomplete cleanly when tapping/clicking anywhere outside the sheet or inputs.
  useEffect(() => {
    if (!activeField) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (autocompleteRef.current?.contains(target)) return;
      if (target.closest('input')) return;
      setActiveField(null);
    };
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, [activeField]);

  // Open mobile sheet from peek to split view when routes load; leave 'full' open if user expanded it.
  useEffect(() => {
    if (loadingRoutes || routes.length > 0) {
      if (sheetStateRef.current === 'peek') {
        lastHeightRef.current = null;
        setSheetHeightPx(null);
        setSheetState('half');
        if (onSheetLayoutChange && isMobile) onSheetLayoutChange(0.54, false);
      }
    } else if (isMobile && sheetStateRef.current === 'half' && sheetHeightPx === null) {
      onSheetLayoutChange?.(0.44, false);
    }
  }, [loadingRoutes, routes.length, isMobile]);

  useEffect(() => {
    if (activeField !== 'origin') {
      setOriginText(origin ? origin.name : '');
    }
  }, [origin, activeField]);

  useEffect(() => {
    if (activeField !== 'destination') {
      setDestText(destination ? destination.name : '');
    }
  }, [destination, activeField]);

  useEffect(() => {
    if (!activeField) {
      // Record abandoned searches (>= 3 chars typed, no suggestion picked before closing).
      const prev = lastTypedQueryRef.current;
      if (prev && !pickedInSessionRef.current && prev.text.length >= 3 && !looksLikeCoordinates(prev.text)) {
        const key = `${prev.hadResults ? 'abandoned' : 'no_results'}:${prev.text.toLowerCase()}`;
        if (lastLoggedMissRef.current !== key) {
          lastLoggedMissRef.current = key;
          api.recordSearchMiss(prev.text, 'planner', prev.hadResults ? 'abandoned' : 'no_results');
        }
      }
      lastTypedQueryRef.current = null;
      pickedInSessionRef.current = false;
      setSuggestions([]);
      setPlaceSuggestions([]);
      setGeocoding(false);
      return;
    }
    const q = (activeField === 'origin' ? originText : destText).trim();
    pickedInSessionRef.current = false;
    if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current);
    geocodeAbortRef.current?.abort();

    const reqId = ++searchReqIdRef.current;
    if (networkNodesRef.current && q) {
      setSuggestions(searchNodesLocally(networkNodesRef.current, q, 6));
    }
    searchTimerRef.current = window.setTimeout(async () => {
      setGeocodeMsg(null);
      const nodeSearch = findStops(q, 6)
        .catch((): TransitNode[] => [])
        .then((found) => {
          if (searchReqIdRef.current === reqId) setSuggestions(found);
          return found;
        });
      let placeList: GeocodedPlace[] = [];
      if (q.length >= 2) {
        const ctrl = new AbortController();
        geocodeAbortRef.current = ctrl;
        setGeocoding(true);
        try {
          placeList = await searchKolkataPlaces(q, 5, ctrl.signal);
          if (!ctrl.signal.aborted && searchReqIdRef.current === reqId) {
            setPlaceSuggestions(placeList);
          }
        } finally {
          if (!ctrl.signal.aborted && searchReqIdRef.current === reqId) setGeocoding(false);
        }
      } else {
        setPlaceSuggestions([]);
        setGeocoding(false);
      }
      const nodeList = await nodeSearch;
      if (searchReqIdRef.current === reqId && q.length >= 2) {
        const hadResults = nodeList.length > 0 || placeList.length > 0;
        lastTypedQueryRef.current = { field: activeField, text: q, hadResults };
        if (!hadResults && q.length >= 3 && !looksLikeCoordinates(q)) {
          const key = `no_results:${q.toLowerCase()}`;
          if (lastLoggedMissRef.current !== key) {
            lastLoggedMissRef.current = key;
            api.recordSearchMiss(q, 'planner', 'no_results');
          }
        }
      }
    }, 180);

    return () => {
      if (searchTimerRef.current) window.clearTimeout(searchTimerRef.current);
      geocodeAbortRef.current?.abort();
    };
  }, [activeField, originText, destText]);

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) || null;

  function applyPlace(field: 'origin' | 'destination', place: PlacePoint) {
    pickedInSessionRef.current = true;
    lastTypedQueryRef.current = null;
    if (field === 'origin') {
      onSetOrigin(place);
      setOriginText(place.name);
    } else {
      onSetDestination(place);
      setDestText(place.name);
    }
    setActiveField(null);
    setGeocodeMsg(null);
    setViewMode('list');
  }

  function chooseSuggestion(node: TransitNode) {
    applyPlace(activeField ?? 'destination', {
      name: node.name,
      lat: node.lat,
      lng: node.lng,
      source: 'node',
      nodeId: node.id,
    });
  }

  function chooseGeocodedPlace(p: GeocodedPlace) {
    applyPlace(activeField ?? 'destination', {
      name: p.name,
      lat: p.lat,
      lng: p.lng,
      source: 'geocode',
    });
  }

  function handleSaveSlot(slot: SavedSlot) {
    const target = destination || origin;
    if (!target) return;
    const next = savePlaceSlot(slot, target);
    setSavedPlaces(next);
    const label = slot === 'home' ? 'Home' : slot === 'college' ? 'College' : 'Work';
    setSavingSlotMsg(`Saved "${target.name}" as ${label}`);
    window.setTimeout(() => setSavingSlotMsg(null), 2200);
  }

  function handleClearSlot(slot: SavedSlot) {
    setSavedPlaces(savePlaceSlot(slot, null));
  }

  type AcItem =
    | { kind: 'node'; node: TransitNode }
    | { kind: 'place'; place: GeocodedPlace };

  const acItems: AcItem[] = [
    ...suggestions.map((node): AcItem => ({ kind: 'node', node })),
    ...placeSuggestions.map((place): AcItem => ({ kind: 'place', place })),
  ];

  function handleInputKeyDown(field: 'origin' | 'destination', e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      setActiveField(null);
      setHighlightIdx(-1);
      (e.target as HTMLInputElement).blur();
      return;
    }
    if (e.key === 'ArrowDown') {
      if (acItems.length === 0) return;
      e.preventDefault();
      setHighlightIdx((prev) => (prev + 1) % acItems.length);
      return;
    }
    if (e.key === 'ArrowUp') {
      if (acItems.length === 0) return;
      e.preventDefault();
      setHighlightIdx((prev) => (prev <= 0 ? acItems.length - 1 : prev - 1));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightIdx >= 0 && highlightIdx < acItems.length) {
        const picked = acItems[highlightIdx];
        if (picked.kind === 'place') chooseGeocodedPlace(picked.place);
        else chooseSuggestion(picked.node);
        return;
      }
      resolveFreeText(field, field === 'origin' ? originText : destText);
    }
  }

  async function resolveFreeText(field: 'origin' | 'destination', raw: string) {
    const q = raw.trim();
    if (!q) return;
    setGeocoding(true);
    setGeocodeMsg(null);
    try {
      // 1. Prefer exact, normalized, alias, or typo-tolerant transit hub match from our graph
      //    so queries like "BE College", "B. E. College", or "Sibpur" never snap to a distant landmark.
      const nodes = looksLikeCoordinates(q) ? [] : await findStops(q, 1).catch(() => []);
      if (nodes.length > 0 && scoreNodeMatch(nodes[0], q, { includeZone: false }) >= 28) {
        applyPlace(field, {
          name: nodes[0].name,
          lat: nodes[0].lat,
          lng: nodes[0].lng,
          source: 'node',
          nodeId: nodes[0].id,
        });
        return;
      }
      // 2. Fallback to OpenStreetMap (Photon) for shops, landmarks, gates & addresses.
      const places = await searchKolkataPlaces(q, 1);
      if (places.length > 0) {
        applyPlace(field, {
          name: places[0].name,
          lat: places[0].lat,
          lng: places[0].lng,
          source: 'geocode',
        });
        return;
      }
      // 3. Also accept lower-priority zone-only stop matches if Photon found nothing.
      if (nodes.length > 0) {
        applyPlace(field, {
          name: nodes[0].name,
          lat: nodes[0].lat,
          lng: nodes[0].lng,
          source: 'node',
          nodeId: nodes[0].id,
        });
        return;
      }
      if (q.length >= 2 && !looksLikeCoordinates(q)) {
        api.recordSearchMiss(q, 'planner', 'no_results');
      }
      setGeocodeMsg(`Couldn’t find “${q}” in Kolkata. Try adding a landmark or pick a pin on the map.`);
    } finally {
      setGeocoding(false);
    }
  }

  return (
    <aside
      ref={sheetRef}
      onPointerDown={(e) => handleSheetPointerDown(e, false)}
      onPointerMove={handleSheetPointerMove}
      onPointerUp={handleSheetPointerEnd}
      onPointerCancel={handleSheetPointerEnd}
      style={
        isMobile && sheetHeightPx !== null
          ? { height: `${sheetHeightPx}px`, maxHeight: '90dvh' }
          : undefined
      }
      className={`fixed inset-x-0 bottom-0 z-30 w-full rounded-t-3xl md:rounded-2xl md:inset-x-auto md:top-4 md:left-4 md:bottom-4 md:w-[392px] flex flex-col bg-white border border-slate-200/90 shadow-[0_-10px_35px_rgba(15,23,42,0.14)] md:shadow-float overflow-hidden pointer-events-auto pb-safe md:pb-0 transition-[height,max-height] duration-200 ease-out [contain:layout_style] ${
        sheetHeightPx !== null && isMobile
          ? ''
          : sheetState === 'peek'
          ? 'h-[172px] md:h-auto max-h-[172px] md:max-h-none'
          : sheetState === 'full'
          ? 'h-[85dvh] md:h-auto max-h-[85dvh] md:max-h-none'
          : isIdleEmpty
          ? 'h-[44dvh] md:h-auto max-h-[44dvh] md:max-h-none'
          : 'h-[54dvh] md:h-auto max-h-[54dvh] md:max-h-none'
      }`}
    >
      {/* Mobile sheet controls: slide up/down freely OR tap Map / Split / Full */}
      <div
        data-sheet-handle
        onPointerDown={(e) => handleSheetPointerDown(e, true)}
        onPointerMove={handleSheetPointerMove}
        onPointerUp={handleSheetPointerEnd}
        onPointerCancel={handleSheetPointerEnd}
        className="md:hidden px-4 pt-2 pb-1.5 flex items-center justify-between border-b border-slate-100/80 shrink-0 touch-none select-none cursor-grab active:cursor-grabbing"
      >
        <div className="flex-1 flex items-center gap-2 py-1 pr-2">
          <span className="w-10 h-1.5 rounded-full bg-slate-300" />
          <span className="text-[10px] font-semibold text-slate-400">Drag</span>
        </div>
        <div className="inline-flex rounded-full bg-slate-100 p-0.5 text-[10px] font-bold shrink-0">
          <button
            type="button"
            onClick={() => applySheetPreset('peek')}
            className={`px-2.5 py-1 rounded-full transition ${
              sheetState === 'peek' ? 'bg-white text-[#004B8D] shadow-sm' : 'text-slate-500'
            }`}
          >
            Map
          </button>
          <button
            type="button"
            onClick={() => applySheetPreset('half')}
            className={`px-2.5 py-1 rounded-full transition ${
              sheetState === 'half' ? 'bg-white text-[#004B8D] shadow-sm' : 'text-slate-500'
            }`}
          >
            Split
          </button>
          <button
            type="button"
            onClick={() => applySheetPreset('full')}
            className={`px-2.5 py-1 rounded-full transition ${
              sheetState === 'full' ? 'bg-white text-[#004B8D] shadow-sm' : 'text-slate-500'
            }`}
          >
            Full
          </button>
        </div>
      </div>

      {/* Brand header (hidden in compact mobile Map peek mode so inputs stay visible) */}
      <div className={`px-4 pt-2 md:pt-3.5 pb-2.5 items-center justify-between border-b border-slate-100 shrink-0 ${sheetState === 'peek' ? 'hidden md:flex' : 'flex'}`}>
        <div className="flex items-center gap-2.5">
          <button
            onClick={onBackHome}
            title="Back to Home"
            className="p-1.5 -ml-1 rounded-lg text-slate-400 hover:text-[#004B8D] hover:bg-slate-100 transition"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <img
            src="/logo.webp"
            alt="Kolkata Go"
            className="w-9 h-9 object-contain rounded-lg mix-blend-multiply shrink-0"
          />
          <div>
            <h1 className="text-sm font-extrabold tracking-tight text-[#004B8D] leading-none">
              Kolkata Go
            </h1>
            <p className="text-[11px] text-slate-500 mt-0.5 leading-none">
              Metro · Rail · Bus · Auto
            </p>
          </div>
        </div>
        {gpsStatus === 'locating' && (
          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
            <Loader2 className="w-3 h-3 animate-spin" />
            GPS...
          </span>
        )}
        {gpsStatus === 'ready' && origin?.source === 'gps' && (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            Live GPS
          </span>
        )}
      </div>

      {/* Quick directory links: Bus Routes & Metro Lines */}
      <div className={`px-4 py-2 bg-[#F6F9FC] border-b border-slate-100 flex items-center gap-2 shrink-0 ${sheetExpanded ? '' : 'hidden md:flex'}`}>
        <button
          onClick={() => onOpenRoutes('bus')}
          className="flex-1 rounded-lg bg-white border border-slate-200 hover:border-[#004B8D]/40 hover:text-[#004B8D] px-2.5 py-1.5 text-[11px] font-bold text-slate-700 transition text-center"
        >
          Search Bus Routes →
        </button>
        <button
          onClick={() => onOpenRoutes('metro')}
          className="flex-1 rounded-lg bg-white border border-slate-200 hover:border-[#009B5D]/50 hover:text-[#009B5D] px-2.5 py-1.5 text-[11px] font-bold text-slate-700 transition text-center"
        >
          Metro Lines →
        </button>
      </div>

      {/* Minimal-input origin/destination card */}
      <div className="px-4 pt-2.5 md:pt-3 pb-2.5 md:pb-3 space-y-2 md:space-y-2.5 border-b border-slate-100 relative">
        <div className="flex items-center gap-2">
          <div className="flex-1 space-y-2">
            {/* Origin input */}
            <div className="relative flex items-center">
              <div className="absolute left-3 w-2.5 h-2.5 rounded-full bg-blue-600 ring-4 ring-blue-100 pointer-events-none" />
              <input
                value={originText}
                onFocus={() => {
                  setActiveField('origin');
                  applySheetPreset('full');
                }}
                onChange={(e) => setOriginText(e.target.value)}
                onKeyDown={(e) => handleInputKeyDown('origin', e)}
                placeholder="Any address, place or GPS start..."
                className="w-full rounded-xl bg-slate-50 border border-slate-200 pl-8 pr-16 py-2 text-[15px] md:text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 transition"
              />
              <div className="absolute right-1.5 flex items-center gap-0.5">
                <button
                  onClick={onUseGps}
                  title="Use live GPS location"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => onStartPickMode('origin')}
                  title="Pick start on map"
                  className={`p-1.5 rounded-lg transition ${
                    pickMode === 'origin'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Destination input */}
            <div className="relative flex items-center">
              <div className="absolute left-3 w-2.5 h-2.5 rounded-full bg-rose-600 ring-4 ring-rose-100 pointer-events-none" />
              <input
                value={destText}
                onFocus={() => {
                  setActiveField('destination');
                  applySheetPreset('full');
                }}
                onChange={(e) => setDestText(e.target.value)}
                onKeyDown={(e) => handleInputKeyDown('destination', e)}
                placeholder="Type any place, street or landmark..."
                className="w-full rounded-xl bg-slate-50 border border-slate-200 pl-8 pr-20 py-2.5 text-[15px] md:text-xs font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:bg-white focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition"
              />
              <div className="absolute right-1.5 flex items-center gap-0.5">
                {destText.trim().length > 1 && (
                  <button
                    onClick={() => resolveFreeText('destination', destText)}
                    title="Find nearest stops & routes"
                    className="p-1.5 rounded-lg bg-[#004B8D] text-white hover:bg-[#003a6e] transition"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                {destination && (
                  <button
                    onClick={() => {
                      onSetDestination(null);
                      setDestText('');
                      setGeocodeMsg(null);
                      setViewMode('list');
                    }}
                    title="Clear destination"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  onClick={() => onStartPickMode('destination')}
                  title="Pick destination on map"
                  className={`p-1.5 rounded-lg transition ${
                    pickMode === 'destination'
                      ? 'bg-rose-600 text-white'
                      : 'text-slate-400 hover:text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          <button
            onClick={() => {
              setActiveField(null);
              onSwap();
            }}
            title="Swap origin and destination"
            className="shrink-0 p-2 rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition"
          >
            <ArrowUpDown className="w-4 h-4" />
          </button>
        </div>

        {/* Hybrid Autocomplete: Exact Places & Addresses + Transit Hubs */}
        {activeField && (placeSuggestions.length > 0 || suggestions.length > 0 || geocoding) && (
          <div
            ref={autocompleteRef}
            role="listbox"
            aria-label="Location suggestions"
            className="absolute left-4 right-4 top-[114px] md:top-[102px] z-50 rounded-xl bg-white border border-slate-200 shadow-float max-h-[48dvh] md:max-h-72 overflow-y-auto slim-scroll"
          >
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-100 bg-slate-50">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Use ↑↓ · Enter · Esc
              </span>
              <button
                onMouseDown={(e) => {
                  e.preventDefault();
                  setActiveField(null);
                }}
                className="text-[10px] font-semibold text-slate-500 hover:text-slate-800"
              >
                Close
              </button>
            </div>

            {geocoding && (
              <div className="px-3 py-2 flex items-center gap-2 text-[11px] text-slate-500 border-b border-slate-50">
                <Loader2 className="w-3 h-3 animate-spin text-[#004B8D]" />
                Searching Kolkata places & streets...
              </div>
            )}

            {suggestions.length > 0 && (
              <>
                <div className="px-3 py-1 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Transit Hubs & Stops
                </div>
                {suggestions.map((node, sIdx) => {
                  const active = highlightIdx === sIdx;
                  const modeKey =
                    node.type === 'metro'
                      ? 'metro'
                      : node.type === 'rail'
                      ? 'rail'
                      : node.type === 'bus_stop'
                      ? 'bus'
                      : node.type === 'auto_stand'
                      ? 'auto'
                      : 'walk';
                  const meta = MODE_META[modeKey];
                  return (
                    <button
                      key={node.id}
                      role="option"
                      aria-selected={active}
                      data-ac-idx={sIdx}
                      onMouseEnter={() => setHighlightIdx(sIdx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        chooseSuggestion(node);
                      }}
                      className={`w-full px-3 py-2 flex items-center gap-2.5 text-left border-b border-slate-50 last:border-b-0 transition ${
                        active ? 'bg-blue-50 ring-1 ring-inset ring-blue-200' : 'hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: meta.color }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-900 truncate">{node.name}</div>
                        <div className="text-[10px] text-slate-500">
                          {NODE_TYPE_LABEL[node.type]} · {node.zone}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </>
            )}

            {placeSuggestions.length > 0 && (
              <>
                <div className="px-3 py-1 bg-blue-50/60 text-[10px] font-bold uppercase tracking-wider text-[#004B8D]">
                  Places & Addresses (auto-finds nearest stops)
                </div>
                {placeSuggestions.map((p, idx) => {
                  const globalIdx = suggestions.length + idx;
                  const active = highlightIdx === globalIdx;
                  const nearest = networkNodes
                    ? findNearestNodes(networkNodes, p.lat, p.lng, 1, 2.5)[0]
                    : undefined;
                  return (
                    <button
                      key={p.id}
                      role="option"
                      aria-selected={active}
                      data-ac-idx={globalIdx}
                      onMouseEnter={() => setHighlightIdx(globalIdx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        chooseGeocodedPlace(p);
                      }}
                      className={`w-full px-3 py-2 flex items-center gap-2.5 text-left border-b border-slate-50 last:border-b-0 transition ${
                        active ? 'bg-blue-50 ring-1 ring-inset ring-blue-200' : 'hover:bg-blue-50/40'
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-900 truncate">{p.name}</div>
                        <div className="text-[10px] text-slate-500 truncate">{p.subtitle}</div>
                        {nearest && (
                          <div className="text-[10px] font-medium text-[#004B8D] truncate">
                            Nearest: {nearest.node.name} · {formatDistance(nearest.distanceKm)}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </>
            )}
          </div>
        )}

        {geocodeMsg && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-800">
            {geocodeMsg}
          </div>
        )}

        {/* Objective pills */}
        <div className={`grid grid-cols-4 gap-1 bg-slate-100/90 p-1 rounded-xl ${sheetExpanded ? '' : 'hidden md:grid'}`}>
          {OBJECTIVES.map((obj) => {
            const active = objective === obj.id;
            return (
              <button
                key={obj.id}
                onClick={() => onObjectiveChange(obj.id)}
                className={`py-1.5 rounded-lg text-[11px] font-semibold transition ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {obj.label}
              </button>
            );
          })}
        </div>

        {/* Context filters + Leave now / custom departure picker */}
        <div className={`relative flex flex-wrap items-center gap-1.5 ${sheetExpanded ? '' : 'hidden md:flex'}`}>
          <button
            onClick={onToggleLuggage}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
              luggage
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Luggage className="w-3 h-3" />
            With luggage
          </button>
          <button
            onClick={onTogglePreferAc}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
              preferAc
                ? 'bg-sky-600 text-white border-sky-600'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Snowflake className="w-3 h-3" />
            Prefer AC
          </button>
          <button
            type="button"
            onClick={() => setTimePickerOpen((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
              departAt || dayOfWeek !== null
                ? 'bg-indigo-600 text-white border-indigo-600'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Clock className="w-3 h-3" />
            {departAt || dayOfWeek !== null
              ? `${dayOfWeek !== null ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][dayOfWeek] + ' ' : ''}${departAt || 'Now'}`
              : 'Leave now'}
          </button>

          {timePickerOpen && (
            <div className="absolute left-0 right-0 top-full mt-1.5 z-40 rounded-xl bg-white border border-slate-200 shadow-float p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Departure Time (IST)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onDepartChange(null, null);
                    setTimePickerOpen(false);
                  }}
                  className="text-[10px] font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  Use live time
                </button>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="time"
                  value={departAt ?? lastDepartInfo?.departAtIst ?? '09:00'}
                  onChange={(e) =>
                    onDepartChange(
                      e.target.value || null,
                      dayOfWeek !== null ? dayOfWeek : lastDepartInfo?.dayOfWeek ?? new Date().getDay()
                    )
                  }
                  className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/25 focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setTimePickerOpen(false)}
                  className="rounded-lg bg-slate-900 text-white px-3 py-1.5 text-[11px] font-semibold hover:bg-slate-800 transition"
                >
                  Done
                </button>
              </div>
              <div className="grid grid-cols-7 gap-1">
                {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((lbl, idx) => {
                  const selectedDay = dayOfWeek !== null ? dayOfWeek : lastDepartInfo?.dayOfWeek ?? new Date().getDay();
                  const active = selectedDay === idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      title={['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][idx]}
                      onClick={() =>
                        onDepartChange(
                          departAt ?? lastDepartInfo?.departAtIst ?? null,
                          idx
                        )
                      }
                      className={`py-1 rounded-md text-[10px] font-bold transition ${
                        active
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] text-slate-400 leading-snug">
                Filters 1,488 suburban trains (Mon–Sat vs Sun) and Metro operating hours.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area: Empty State / Route Comparison List / Step-by-Step Itinerary */}
      <div className={`flex-1 overflow-hidden flex flex-col ${sheetExpanded ? '' : 'hidden md:flex'}`}>
        {viewMode === 'detail' && selectedRoute ? (
          <ItineraryDrawer
            // Starts afresh when the trains change, so old schedules never linger, but not on every refresh.
            key={`${selectedRoute.id}_${departAt ?? ''}_${dayOfWeek ?? ''}_${selectedRoute.legs.map((l) => l.nextDeparture ?? '').join()}`}
            route={selectedRoute}
            departAtIst={departAt ?? lastDepartInfo?.departAtIst}
            dayOfWeek={dayOfWeek ?? lastDepartInfo?.dayOfWeek}
            highlightedLegIndex={highlightedLegIndex}
            onHighlightLeg={onHighlightLeg}
            onBack={() => setViewMode('list')}
            onReportLeg={onReportLeg}
          />
        ) : (
          <div className="flex-1 overflow-y-auto overscroll-y-contain slim-scroll p-3.5 space-y-2.5">
            {loadingRoutes && (
              <div className="space-y-2.5" aria-busy="true" aria-label="Loading route options">
                <div className="grid grid-cols-3 gap-1.5">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="h-12 rounded-xl bg-slate-100 animate-pulse border border-slate-200/70"
                    />
                  ))}
                </div>
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 animate-pulse"
                  >
                    <div className="flex items-center justify-between">
                      <div className="h-5 w-20 rounded-md bg-slate-200" />
                      <div className="h-4 w-24 rounded-md bg-slate-100" />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="h-5 w-12 rounded-md bg-slate-200" />
                      <div className="h-5 w-16 rounded-md bg-blue-100" />
                      <div className="h-5 w-14 rounded-md bg-emerald-100" />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="h-4 w-14 rounded-full bg-slate-100" />
                      <div className="h-4 w-16 rounded-full bg-slate-100" />
                      <div className="h-4 w-20 rounded-full bg-slate-100" />
                    </div>
                    <div className="h-3.5 w-3/4 rounded bg-slate-100" />
                  </div>
                ))}
              </div>
            )}

            {routeError && !loadingRoutes && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 space-y-2" role="alert">
                <p>{routeError}</p>
                <button
                  type="button"
                  onClick={onRetryRoutes}
                  className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-4 py-2.5 text-xs font-bold transition"
                >
                  Try again
                </button>
              </div>
            )}

            {!destination && !loadingRoutes && (
              <div className="space-y-4 pt-0.5">
                {/* Saved Places (Home / College) stored locally */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <Bookmark className="w-3 h-3" />
                    Saved Places
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(['home', 'college'] as const).map((slot) => {
                      const saved = savedPlaces[slot];
                      const Icon = slot === 'home' ? Home : GraduationCap;
                      const label = slot === 'home' ? 'Home' : 'College';
                      return (
                        <div
                          key={slot}
                          className="group relative rounded-xl border border-slate-200 bg-slate-50 hover:bg-white hover:border-[#004B8D]/40 transition overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (saved) onSetDestination(saved);
                              else handleSaveSlot(slot);
                            }}
                            className={`w-full pl-3 py-2.5 flex items-center gap-2 text-left ${saved ? 'pr-8' : 'pr-3'}`}
                          >
                            <span
                              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                saved
                                  ? 'bg-[#004B8D] text-white'
                                  : 'bg-white border border-slate-200 text-slate-400'
                              }`}
                            >
                              {saved ? <Icon className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-bold text-slate-900 leading-tight">
                                {label}
                              </div>
                              <div className="text-[10px] text-slate-500 truncate">
                                {saved ? saved.name : 'Tap to save start'}
                              </div>
                            </div>
                          </button>
                          {saved && (
                            <button
                              type="button"
                              title={`Remove saved ${label}`}
                              aria-label={`Remove saved ${label}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleClearSlot(slot);
                              }}
                              className="absolute top-0.5 right-0.5 p-2 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:!opacity-100 transition"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {savingSlotMsg && (
                    <div className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
                      {savingSlotMsg}
                    </div>
                  )}
                </div>

                {/* Recent Trips */}
                {recentTrips.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        <History className="w-3 h-3" />
                        Recent Trips
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          clearRecentTrips();
                          setRecentTrips([]);
                        }}
                        className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400 hover:text-rose-600 transition"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                        Clear
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white overflow-hidden">
                      {recentTrips.map((trip) => (
                        <button
                          key={trip.id}
                          type="button"
                          onClick={() => {
                            if (onSelectTrip) {
                              onSelectTrip(trip.origin, trip.destination);
                            } else {
                              onSetOrigin(trip.origin);
                              onSetDestination(trip.destination);
                            }
                          }}
                          className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-blue-50/50 transition"
                        >
                          <History className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {trip.destination.name}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              From {trip.origin.name}
                            </div>
                          </div>
                          <ArrowRight className="w-3 h-3 text-slate-300 shrink-0" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    <Search className="w-3 h-3" />
                    Popular Destinations
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_DESTS.map((d) => (
                      <button
                        key={d.nodeId}
                        onClick={() => onSetDestination(d)}
                        className="rounded-xl border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 hover:text-blue-700 px-3 py-1.5 text-xs font-medium text-slate-700 transition"
                      >
                        {d.name.replace(' Metro', '').replace(' Bus Stand', '').replace(' Crossing', '')}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {!loadingRoutes && destination && routes.length > 0 && (
              <>
                {/* Quick Save Destination as Home / College */}
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {showAllRoutes || shortList.length === routes.length
                      ? `${routes.length} Route Option${routes.length === 1 ? '' : 's'}`
                      : `Best ${shortList.length} of ${routes.length} Routes`}
                  </span>
                  <div className="flex items-center gap-1">
                    {(['home', 'college'] as const).map((slot) => {
                      const isSavedHere = savedPlaces[slot]?.name === destination.name;
                      const Icon = slot === 'home' ? Home : GraduationCap;
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => handleSaveSlot(slot)}
                          title={`Save destination as ${slot === 'home' ? 'Home' : 'College'}`}
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition ${
                            isSavedHere
                              ? 'bg-[#004B8D] text-white border-[#004B8D]'
                              : 'bg-white text-slate-500 border-slate-200 hover:border-[#004B8D]/40 hover:text-[#004B8D]'
                          }`}
                        >
                          <Icon className="w-2.5 h-2.5" />
                          {slot === 'home' ? 'Home' : 'College'}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {savingSlotMsg && (
                  <div className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
                    {savingSlotMsg}
                  </div>
                )}

                {/* Quick Side-by-Side Comparison Strip */}
                {routes.length >= 2 && (() => {
                  const { fastest, cheapest, fewest } = pickHighlights(routes);
                  const items = [
                    { key: 'fast', title: 'Fastest', opt: fastest, primary: formatDuration(fastest.totalTimeMin), secondary: formatFare(fastest.totalFareInr) },
                    { key: 'cheap', title: 'Cheapest', opt: cheapest, primary: formatFare(cheapest.totalFareInr), secondary: formatDuration(cheapest.totalTimeMin) },
                    {
                      key: 'fewest',
                      title: fewest.transfers === 0 ? 'Direct' : 'Fewest hops',
                      opt: fewest,
                      primary: fewest.transfers === 0 ? '0 hops' : `${fewest.transfers} hop${fewest.transfers === 1 ? '' : 's'}`,
                      secondary: formatDuration(fewest.totalTimeMin),
                    },
                  ];
                  return (
                    <div className="grid grid-cols-3 gap-1.5">
                      {items.map((item) => {
                        const isSel = item.opt.id === selectedRouteId;
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => onSelectRoute(item.opt.id)}
                            className={`rounded-xl border px-2.5 py-1.5 text-left transition ${
                              isSel
                                ? 'bg-blue-50/70 border-blue-400 text-[#004B8D]'
                                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                              {item.title}
                            </div>
                            <div className="text-xs font-extrabold leading-tight mt-0.5 truncate">
                              {item.primary}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">{item.secondary}</div>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}

                {snappedInfo && (
                  <div className="text-[10px] text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-1 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#009B5D] shrink-0" />
                    Nearest stops matched: <strong className="text-slate-700">{snappedInfo.origin}</strong> near start ·{' '}
                    <strong className="text-slate-700">{snappedInfo.destination}</strong> near destination
                  </div>
                )}

                {(showAllRoutes ? routes : shortList).map((opt) => {
                  const selected = opt.id === selectedRouteId;
                  return (
                    <button
                      key={opt.id}
                      onClick={() => {
                        onSelectRoute(opt.id);
                        setViewMode('detail');
                      }}
                      className={`w-full text-left rounded-xl border p-3.5 transition-colors space-y-2 [content-visibility:auto] [contain-intrinsic-size:auto_112px] ${
                        selected
                          ? 'bg-blue-50/45 border-blue-500 ring-1 ring-blue-500/20 shadow-card'
                          : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-card'
                      }`}
                    >
                      {/* Top row: ETA + Fare + Distance */}
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-2">
                          <span className="text-base font-extrabold text-slate-900">
                            {formatDuration(opt.totalTimeMin)}
                          </span>
                          {opt.delayMin >= 2 && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-md">
                              <AlertTriangle className="w-2.5 h-2.5" />+{Math.round(opt.delayMin)}m
                            </span>
                          )}
                        </div>
                        <div className="text-right">
                          <span className="text-sm font-bold text-slate-900">
                            {formatFare(opt.totalFareInr)}
                          </span>
                          <span className="text-[11px] text-slate-400 ml-1.5">
                            {formatDistance(opt.totalDistanceKm)}
                          </span>
                        </div>
                      </div>

                      {/* Compact multi-modal leg chip chain with walk icon */}
                      <div className="flex flex-wrap items-center gap-1">
                        {opt.legs.map((leg, idx) => (
                          <div key={idx} className="flex items-center gap-1">
                            <span
                              className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold text-white"
                              style={{
                                backgroundColor:
                                  leg.mode === 'walk'
                                    ? '#64748B'
                                    : leg.lineColor || MODE_META[leg.mode].color,
                              }}
                            >
                              {leg.mode === 'walk' ? (
                                <>
                                  <Footprints className="w-2.5 h-2.5" />
                                  {Math.round(leg.liveTimeMin)}m
                                </>
                              ) : (
                                shortLegLabel(leg.routeName, leg.mode)
                              )}
                            </span>
                            {idx < opt.legs.length - 1 && (
                              <span className="text-slate-300 text-[10px] font-bold">›</span>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Badges incl. explicit transfer count pill */}
                      <div className="flex flex-wrap items-center gap-1">
                        {opt.badges.slice(0, 2).map((b) => (
                          <span
                            key={b}
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              b === 'Fastest'
                                ? 'bg-blue-100 text-blue-800'
                                : b === 'Lowest Fare'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {b}
                          </span>
                        ))}
                        <span className="rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 text-[10px] font-semibold">
                          {opt.transfers === 0
                            ? 'Direct'
                            : `${opt.transfers} transfer${opt.transfers === 1 ? '' : 's'}`}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            opt.trafficRisk === 'High'
                              ? 'bg-rose-50 text-rose-700'
                              : opt.trafficRisk === 'Moderate'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {opt.trafficRisk} risk
                        </span>
                      </div>

                      {/* Clean 2-line summary (no ugly mid-word ellipsis) */}
                      <div className="flex items-end justify-between gap-2 text-[11px] text-slate-500 pt-1.5 border-t border-slate-100">
                        <span className="line-clamp-2 leading-snug">{opt.tradeOffSummary}</span>
                        <span className="shrink-0 font-semibold text-blue-600">Details →</span>
                      </div>
                    </button>
                  );
                })}

                {shortList.length < routes.length && (
                  <button
                    type="button"
                    onClick={() => setShowAllRoutes((v) => !v)}
                    aria-expanded={showAllRoutes}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 hover:bg-white hover:border-[#004B8D]/40 py-3 text-xs font-bold text-[#004B8D] transition"
                  >
                    {showAllRoutes
                      ? 'Show fewer routes'
                      : `Show ${routes.length - shortList.length} more route${routes.length - shortList.length === 1 ? '' : 's'}`}
                  </button>
                )}
              </>
            )}

            {!loadingRoutes && destination && routes.length === 0 && !routeError && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-center text-xs text-slate-600">
                No viable route found with current disruptions. Try switching traffic conditions or
                choosing another nearby hub.
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}

function shortLegLabel(routeName: string, mode: string): string {
  if (mode === 'metro') {
    if (routeName.includes('Blue')) return 'Blue';
    if (routeName.includes('Green')) return 'Green';
    if (routeName.includes('Orange')) return 'Orange';
    if (routeName.includes('Purple')) return 'Purple';
    if (routeName.includes('Yellow')) return 'Yellow';
    return 'Metro';
  }
  if (mode === 'bus') {
    const match = routeName.match(
      /(RT-\d+|ACT-\d+|AC-\w+|VS-\w+|ST-\w+|DN-\w+|KB-\w+|EB-\w+|AS-\w+|SD-\w+|C-\d+[A-Z]?(?:\/\d+)?|M-\d+[A-Z]?|S-\d+[A-Z]?(?:\/[A-Z0-9]+)?|E-\d+[A-Z]?|T-\d+[A-Z]?|\d+-N|\d+[A-Z]?(?:\/\d+)?)/i
    );
    if (!match) return 'Bus';
    const code = match[1].toUpperCase();
    return code;
  }
  if (mode === 'rail') return 'Rail';
  if (mode === 'auto') return 'Auto';
  return routeName;
}
