import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type {
  LatLng,
  NetworkEdgeView,
  NetworkResponse,
  PlacePoint,
  RouteOption,
  TransitNode,
  TransitReport,
  TransportMode,
} from '../types/transit';
import { escapeHtml, ISSUE_META, MODE_META, NODE_TYPE_LABEL } from '../lib/format';

interface MapCanvasProps {
  network: NetworkResponse | null;
  origin: PlacePoint | null;
  gpsAccuracyMeters?: number | null;
  destination: PlacePoint | null;
  routes: RouteOption[];
  selectedRouteId: string | null;
  highlightedLegIndex?: number | null;
  mobileSheetBottomRatio?: number;
  sheetFitKey?: number;
  recenterSignal?: number;
  reports: TransitReport[];
  visibleModes: Record<TransportMode, boolean>;
  showIncidents: boolean;
  pickMode: 'origin' | 'destination' | 'report' | null;
  onMapPick: (point: LatLng) => void;
  onNodeClick: (node: TransitNode) => void;
  onReportClick?: (report: TransitReport) => void;
}

interface BackgroundLine {
  layer: L.Polyline;
  /** Position in `network.edges`, which live updates keep. */
  edgeIndex: number;
  status: NetworkEdgeView['status'];
}

function lineStyle(edge: NetworkEdgeView, hasActiveRoute: boolean): L.PolylineOptions {
  const isSuspended = edge.status === 'suspended';
  const isDisrupted = edge.status === 'congested' || edge.status === 'diverted';
  const weight =
    edge.mode === 'metro' ? 3.5 : edge.mode === 'rail' ? 2.6 : edge.mode === 'bus' ? 2.0 : 1.7;
  return {
    color: isSuspended ? '#DC2626' : edge.lineColor,
    weight: isDisrupted ? weight + 0.8 : weight,
    opacity: isSuspended ? 0.8 : hasActiveRoute ? 0.2 : isDisrupted ? 0.88 : 0.62,
    dashArray: isSuspended
      ? '5, 6'
      : edge.mode === 'rail'
      ? '8, 5'
      : edge.mode === 'auto'
      ? '2, 5'
      : undefined,
  };
}

/** Lines are drawn in batches, so the phone can respond to touches in between. */
const LINES_PER_BATCH = 800;
const LINES_PANE = 'network-lines';

const KOLKATA_CENTER: [number, number] = [22.558, 88.368];

export function MapCanvas({
  network,
  origin,
  gpsAccuracyMeters = null,
  destination,
  routes,
  selectedRouteId,
  highlightedLegIndex = null,
  mobileSheetBottomRatio = 0.54,
  sheetFitKey = 0,
  recenterSignal = 0,
  reports,
  visibleModes,
  showIncidents,
  pickMode,
  onMapPick,
  onNodeClick,
  onReportClick,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const bgLayerRef = useRef<L.LayerGroup | null>(null);
  const nodeLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const incidentLayerRef = useRef<L.LayerGroup | null>(null);
  const lastFitRouteRef = useRef<string | null>(null);
  const lastSheetFitKeyRef = useRef<number>(0);
  const lastRecenterRef = useRef<number>(0);

  const pickModeRef = useRef(pickMode);
  const onMapPickRef = useRef(onMapPick);
  const onNodeClickRef = useRef(onNodeClick);
  const onReportClickRef = useRef(onReportClick);
  const bgLinesRef = useRef<BackgroundLine[]>([]);
  const linesRendererRef = useRef<L.Canvas | null>(null);
  const drawTimerRef = useRef<number | undefined>(undefined);
  const drawnRef = useRef<{
    nodes: TransitNode[];
    edgeCount: number;
    visibleModes: Record<TransportMode, boolean>;
  } | null>(null);
  const networkRef = useRef(network);
  networkRef.current = network;
  const nodeMarkersRef = useRef<L.CircleMarker[]>([]);
  const hasActiveRouteRef = useRef(routes.length > 0);
  pickModeRef.current = pickMode;
  onMapPickRef.current = onMapPick;
  onNodeClickRef.current = onNodeClick;
  onReportClickRef.current = onReportClick;
  hasActiveRouteRef.current = routes.length > 0;

  // Initialize Leaflet map once with GPU-friendly Canvas renderer for smooth 60fps pan/zoom.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: KOLKATA_CENTER,
      zoom: 12,
      minZoom: 11,
      maxZoom: 18,
      zoomControl: false,
      attributionControl: true,
      preferCanvas: true,
    });

    const cartoKey = process.env.NEXT_PUBLIC_CARTO_API_KEY;
    if (cartoKey) {
      L.tileLayer(
        `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoKey)}`,
        {
          subdomains: 'abcd',
          maxZoom: 19,
          attribution: '&copy; OpenStreetMap &copy; CARTO',
        }
      ).addTo(map);
    } else {
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        className: 'osm-light-tiles',
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(map);
    }

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    // The network has a canvas of its own below the stops and the trip, so that changing those
    // does not paint thousands of lines again.
    const linesPane = map.createPane(LINES_PANE);
    linesPane.style.zIndex = '390';
    linesPane.style.pointerEvents = 'none';
    linesRendererRef.current = L.canvas({ pane: LINES_PANE });

    bgLayerRef.current = L.layerGroup().addTo(map);
    nodeLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    incidentLayerRef.current = L.layerGroup().addTo(map);
    markerLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (pickModeRef.current) {
        onMapPickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
      }
    });

    mapRef.current = map;

    return () => {
      window.clearTimeout(drawTimerRef.current);
      map.remove();
      mapRef.current = null;
      drawnRef.current = null;
    };
  }, []);

  // Update cursor when user is picking a point on the map.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.style.cursor = pickMode ? 'crosshair' : '';
  }, [pickMode]);

  // Draw background Kolkata transit network lines & clickable station dots only when
  // network data or visible modes change (never torn down on unrelated UI state changes).
  useEffect(() => {
    const bgGroup = bgLayerRef.current;
    const nodeGroup = nodeLayerRef.current;
    if (!bgGroup || !nodeGroup || !network) return;

    // A live update keeps the stops and lines, so only the lines whose status changed are restyled.
    const drawn = drawnRef.current;
    if (
      drawn &&
      drawn.nodes === network.nodes &&
      drawn.edgeCount === network.edges.length &&
      drawn.visibleModes === visibleModes
    ) {
      for (const line of bgLinesRef.current) {
        const edge = network.edges[line.edgeIndex];
        if (edge.status === line.status) continue;
        line.status = edge.status;
        line.layer.setStyle(lineStyle(edge, hasActiveRouteRef.current));
      }
      return;
    }
    window.clearTimeout(drawTimerRef.current);
    drawnRef.current = { nodes: network.nodes, edgeCount: network.edges.length, visibleModes };

    bgGroup.clearLayers();
    nodeGroup.clearLayers();

    const hasActiveRoute = hasActiveRouteRef.current;
    const bgLines: BackgroundLine[] = [];
    const nodeMarkers: L.CircleMarker[] = [];

    // Deduplicate bidirectional visual overlap by sorting node IDs.
    const drawnPairs = new Set<string>();
    const toDraw: number[] = [];

    for (const [edgeIndex, edge] of network.edges.entries()) {
      if (edge.mode === 'walk') continue;
      if (!visibleModes[edge.mode]) continue;

      const pairKey = `${edge.routeId}::${[edge.from, edge.to].sort().join('--')}`;
      if (drawnPairs.has(pairKey)) continue;
      drawnPairs.add(pairKey);

      toDraw.push(edgeIndex);
    }

    const drawBatch = (start: number) => {
      // Conditions or the trip may have changed since the previous batch.
      const edges = networkRef.current?.edges ?? network.edges;
      for (const edgeIndex of toDraw.slice(start, start + LINES_PER_BATCH)) {
        const edge = edges[edgeIndex];
        if (!edge) continue;
        const layer = L.polyline(edge.polyline, {
          ...lineStyle(edge, hasActiveRouteRef.current),
          renderer: linesRendererRef.current ?? undefined,
          pane: LINES_PANE,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }).addTo(bgGroup);
        bgLines.push({ layer, edgeIndex, status: edge.status });
      }
      const next = start + LINES_PER_BATCH;
      if (next < toDraw.length) drawTimerRef.current = window.setTimeout(() => drawBatch(next), 30);
    };
    drawBatch(0);

    // Draw subtle station circles for Metro, Rail & major stops.
    for (const node of network.nodes) {
      const modeKey: TransportMode =
        node.type === 'metro'
          ? 'metro'
          : node.type === 'rail'
          ? 'rail'
          : node.type === 'bus_stop'
          ? 'bus'
          : node.type === 'auto_stand'
          ? 'auto'
          : 'walk';
      if (!visibleModes[modeKey]) continue;

      const radius = node.type === 'metro' ? 4.5 : node.type === 'rail' ? 4 : 3;
      const strokeColor = MODE_META[modeKey].color;

      const marker = L.circleMarker([node.lat, node.lng], {
        radius,
        color: strokeColor,
        weight: node.type === 'metro' ? 2 : 1.5,
        fillColor: '#FFFFFF',
        fillOpacity: hasActiveRoute ? 0.55 : 0.96,
        opacity: hasActiveRoute ? 0.45 : 0.95,
      });

      marker.bindTooltip(
        `<div style="font-size:12px;font-weight:600;color:#0f172a">${escapeHtml(node.name)}</div>
         <div style="font-size:11px;color:#64748b">${NODE_TYPE_LABEL[node.type]} · ${escapeHtml(node.zone)}</div>`,
        { direction: 'top', offset: [0, -6], opacity: 0.97 }
      );

      marker.on('click', () => {
        if (!pickModeRef.current) onNodeClickRef.current(node);
      });

      marker.addTo(nodeGroup);
      nodeMarkers.push(marker);
    }

    bgLinesRef.current = bgLines;
    nodeMarkersRef.current = nodeMarkers;
  }, [network, visibleModes]);

  // Fast restyle when routes appear/clear instead of tearing down thousands of background layers.
  const hasRoutes = routes.length > 0;
  useEffect(() => {
    const edges = networkRef.current?.edges;
    for (const line of edges ? bgLinesRef.current : []) {
      if (line.status === 'suspended') continue;
      line.layer.setStyle({ opacity: lineStyle(edges![line.edgeIndex], hasRoutes).opacity });
    }
    for (const marker of nodeMarkersRef.current) {
      marker.setStyle({
        fillOpacity: hasRoutes ? 0.55 : 0.96,
        opacity: hasRoutes ? 0.45 : 0.95,
      });
    }
  }, [hasRoutes]);

  // Draw active route alternatives (muted) and selected route (crisp cased multi-modal polylines).
  useEffect(() => {
    const group = routeLayerRef.current;
    const map = mapRef.current;
    if (!group || !map) return;

    group.clearLayers();
    if (routes.length === 0) {
      lastFitRouteRef.current = null;
      return;
    }

    const selected = routes.find((r) => r.id === selectedRouteId) || routes[0];
    const bounds = L.latLngBounds([]);
    const focusBounds = L.latLngBounds([]);
    const hasLegFocus =
      highlightedLegIndex !== null &&
      highlightedLegIndex >= 0 &&
      highlightedLegIndex < selected.legs.length;

    // Draw unselected routes underneath in translucent slate (extra faint when focused on a leg).
    for (const opt of routes) {
      if (opt.id === selected.id) continue;
      for (const leg of opt.legs) {
        const coords: [number, number][] = leg.polyline.map((p) => [p.lat, p.lng]);
        if (coords.length < 2) continue;
        L.polyline(coords, {
          color: '#64748B',
          weight: 4.5,
          opacity: hasLegFocus ? 0.14 : 0.34,
          dashArray: leg.mode === 'walk' ? '4, 6' : undefined,
          lineCap: 'round',
        }).addTo(group);
      }
    }

    // Draw selected route with white halo casing; mute non-focused legs when a leg is tapped.
    const drawLeg = (legIdx: number, isFocusedPass: boolean) => {
      const leg = selected.legs[legIdx];
      const coords: [number, number][] = leg.polyline.map((p) => [p.lat, p.lng]);
      if (coords.length < 2) return;
      if (!isFocusedPass) {
        coords.forEach((c) => bounds.extend(c));
      } else {
        coords.forEach((c) => focusBounds.extend(c));
      }
      const dimmed = hasLegFocus && legIdx !== highlightedLegIndex;
      const haloOpacity = dimmed ? 0.35 : isFocusedPass ? 1 : 0.96;
      const lineOpacity = dimmed ? 0.25 : 1;

      if (leg.mode === 'walk') {
        L.polyline(coords, {
          color: '#FFFFFF',
          weight: isFocusedPass ? 8.5 : 7,
          opacity: haloOpacity * 0.94,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group);
        L.polyline(coords, {
          color: isFocusedPass ? '#1E293B' : '#475569',
          weight: isFocusedPass ? 4.5 : 3.5,
          opacity: lineOpacity * 0.92,
          dashArray: '3, 7',
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group);
      } else {
        L.polyline(coords, {
          color: '#FFFFFF',
          weight: isFocusedPass ? 11.5 : 9,
          opacity: haloOpacity,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group);

        const poly = L.polyline(coords, {
          color: leg.lineColor || MODE_META[leg.mode].color,
          weight: isFocusedPass ? 7 : 5.5,
          opacity: lineOpacity,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(group);

        poly.bindTooltip(
          `<div style="font-size:12px;font-weight:700;color:#0f172a">${escapeHtml(leg.routeName)}</div>
           <div style="font-size:11px;color:#475569">${Math.round(leg.liveTimeMin)} min · ${leg.stopCount} stop${leg.stopCount === 1 ? '' : 's'}${leg.fareInr > 0 ? ` · ₹${Math.round(leg.fareInr)}` : ''}</div>`,
          { sticky: true }
        );

        // Boarding / alighting hub dots for crisp transfer visibility.
        for (const pt of [leg.from, leg.to]) {
          L.circleMarker([pt.lat, pt.lng], {
            radius: isFocusedPass ? 7.5 : 6,
            color: leg.lineColor || MODE_META[leg.mode].color,
            weight: 3,
            fillColor: '#FFFFFF',
            fillOpacity: dimmed ? 0.35 : 1,
            opacity: lineOpacity,
          })
            .bindTooltip(escapeHtml(pt.name), { direction: 'top', offset: [0, -8] })
            .addTo(group);
        }
      }
    };

    for (let i = 0; i < selected.legs.length; i++) {
      if (hasLegFocus && i === highlightedLegIndex) continue;
      drawLeg(i, false);
    }
    if (hasLegFocus && highlightedLegIndex !== null) {
      drawLeg(highlightedLegIndex, true);
    }

    const fitKey = `${selected.id}::${hasLegFocus ? highlightedLegIndex : 'all'}`;
    const sheetChanged = sheetFitKey !== lastSheetFitKeyRef.current;
    if (sheetChanged) lastSheetFitKeyRef.current = sheetFitKey;

    const targetBounds = hasLegFocus && focusBounds.isValid() ? focusBounds : bounds;
    if (targetBounds.isValid() && (lastFitRouteRef.current !== fitKey || sheetChanged)) {
      lastFitRouteRef.current = fitKey;
      const isMobile = window.innerWidth < 768;
      const clampedRatio = Math.max(0.18, Math.min(0.75, mobileSheetBottomRatio));
      map.fitBounds(targetBounds, {
        paddingTopLeft: isMobile ? [28, 72] : [424, 92],
        paddingBottomRight: isMobile
          ? [28, Math.round(window.innerHeight * clampedRatio) + 18]
          : [64, 64],
        maxZoom: hasLegFocus ? 16 : isMobile ? 14 : 15,
        animate: true,
      });
    }
  }, [routes, selectedRouteId, highlightedLegIndex, mobileSheetBottomRatio, sheetFitKey]);

  // Smoothly recenter map when user taps the floating GPS recenter button.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !origin || recenterSignal === lastRecenterRef.current) return;
    lastRecenterRef.current = recenterSignal;
    const isMobile = window.innerWidth < 768;
    const zoom = Math.max(map.getZoom(), 15);
    if (isMobile) {
      const clampedRatio = Math.max(0.18, Math.min(0.75, mobileSheetBottomRatio));
      const offsetY = Math.round((window.innerHeight * clampedRatio) / 2) - 24;
      const pt = map.project([origin.lat, origin.lng], zoom);
      const shifted = map.unproject([pt.x, pt.y + offsetY], zoom);
      map.flyTo(shifted, zoom, { duration: 0.6 });
    } else {
      const pt = map.project([origin.lat, origin.lng], zoom);
      const shifted = map.unproject([pt.x - 196, pt.y], zoom);
      map.flyTo(shifted, zoom, { duration: 0.6 });
    }
  }, [recenterSignal, origin, mobileSheetBottomRatio]);

  // Draw live crowdsourced incident markers.
  useEffect(() => {
    const group = incidentLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showIncidents) return;

    for (const report of reports) {
      const meta = ISSUE_META[report.issueType];
      const badgeColor =
        report.issueType === 'waterlogging'
          ? '#0284C7'
          : report.issueType === 'roadblock' || report.issueType === 'service_suspended'
          ? '#DC2626'
          : report.issueType === 'diversion'
          ? '#7C3AED'
          : '#D97706';

      const icon = L.divIcon({
        className: 'incident-marker',
        html: `<div style="width:24px;height:24px;border-radius:9999px;background:${badgeColor};border:2.5px solid #fff;box-shadow:0 3px 10px rgba(15,23,42,0.28);display:flex;align-items:center;justify-content:center;color:#fff;font-size:12px;font-weight:800;">!</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      const marker = L.marker([report.lat, report.lng], { icon });
      marker.bindTooltip(
        `<div style="font-size:12px;font-weight:700;color:#0f172a">${meta.label}</div>
         <div style="font-size:11px;color:#475569">${escapeHtml(report.routeName)}</div>
         ${report.comment ? `<div style="font-size:11px;color:#64748b;margin-top:2px">${escapeHtml(report.comment)}</div>` : ''}`,
        { direction: 'top', offset: [0, -10] }
      );
      marker.on('click', () => onReportClickRef.current?.(report));
      marker.addTo(group);
    }
  }, [reports, showIncidents]);

  // Draw Origin (pulsing GPS dot or clean start pin) & Destination markers.
  useEffect(() => {
    const group = markerLayerRef.current;
    if (!group) return;
    group.clearLayers();

    if (origin) {
      if (origin.source === 'gps' && gpsAccuracyMeters && gpsAccuracyMeters > 0) {
        L.circle([origin.lat, origin.lng], {
          radius: Math.min(Math.max(gpsAccuracyMeters, 20), 1500),
          color: '#2563EB',
          weight: 1,
          opacity: 0.35,
          fillColor: '#3B82F6',
          fillOpacity: 0.12,
          interactive: false,
        }).addTo(group);
      }

      const originIcon =
        origin.source === 'gps'
          ? L.divIcon({
              className: 'origin-gps',
              html: `<div class="gps-pulse" style="position:relative;width:16px;height:16px;border-radius:9999px;background:#2563EB;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(37,99,235,0.5);"></div>`,
              iconSize: [16, 16],
              iconAnchor: [8, 8],
            })
          : L.divIcon({
              className: 'origin-pin',
              html: `<div style="width:18px;height:18px;border-radius:9999px;background:#0F172A;border:3px solid #ffffff;box-shadow:0 3px 10px rgba(15,23,42,0.35);"></div>`,
              iconSize: [18, 18],
              iconAnchor: [9, 9],
            });
      L.marker([origin.lat, origin.lng], { icon: originIcon, zIndexOffset: 900 })
        .bindTooltip(`Start: ${escapeHtml(origin.name)}`, { direction: 'top', offset: [0, -10] })
        .addTo(group);
    }

    if (destination) {
      const destIcon = L.divIcon({
        className: 'dest-pin',
        html: `<div style="position:relative;width:28px;height:28px;border-radius:9999px 9999px 9999px 0;background:#E11D48;transform:rotate(-45deg);border:2.5px solid #fff;box-shadow:0 4px 12px rgba(225,29,72,0.45);display:flex;align-items:center;justify-content:center;">
                 <div style="width:9px;height:9px;border-radius:9999px;background:#fff;transform:rotate(45deg);"></div>
               </div>`,
        iconSize: [28, 28],
        iconAnchor: [14, 28],
      });
      L.marker([destination.lat, destination.lng], { icon: destIcon, zIndexOffset: 950 })
        .bindTooltip(`Destination: ${escapeHtml(destination.name)}`, {
          direction: 'top',
          offset: [0, -28],
        })
        .addTo(group);
    }
  }, [origin, gpsAccuracyMeters, destination]);

  return <div ref={containerRef} className="w-full h-full z-0" />;
}
