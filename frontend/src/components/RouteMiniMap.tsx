import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { CatalogRoute } from '../lib/routeCatalog';
import { escapeHtml } from '../lib/format';

interface RouteMiniMapProps {
  route: CatalogRoute;
  fromIdx: number;
  toIdx: number;
}

export default function RouteMiniMap({ route, fromIdx, toIdx }: RouteMiniMapProps) {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!mapElRef.current || mapRef.current) return;
    const map = L.map(mapElRef.current, {
      zoomControl: true,
      attributionControl: true,
    }).setView([22.5653, 88.36], 12);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const coords: [number, number][] =
      route.polyline.length > 1
        ? route.polyline.map((p) => [p.lat, p.lng])
        : route.stops.map((s) => [s.lat, s.lng]);

    if (coords.length > 1) {
      // Soft white halo for crisp readability over light street tiles.
      L.polyline(coords, { color: '#ffffff', weight: 8, opacity: 0.9 }).addTo(group);
      const line = L.polyline(coords, {
        color: route.lineColor,
        weight: route.mode === 'metro' ? 5 : 4,
        opacity: 0.95,
      }).addTo(group);
      map.fitBounds(line.getBounds(), { padding: [26, 26], maxZoom: 15, animate: false });
    }

    route.stops.forEach((s, i) => {
      const isTerminal = i === 0 || i === route.stops.length - 1;
      const isMatched = i === fromIdx || i === toIdx;
      L.circleMarker([s.lat, s.lng], {
        radius: isTerminal || isMatched ? 6.5 : 4,
        color: isMatched ? '#0B2D4D' : route.lineColor,
        weight: isTerminal || isMatched ? 2.5 : 1.5,
        fillColor: isMatched ? '#F5B700' : '#ffffff',
        fillOpacity: 1,
      })
        .bindTooltip(escapeHtml(s.name), { direction: 'top', offset: [0, -6] })
        .addTo(group);
    });

    const resize = window.setTimeout(() => map.invalidateSize(), 60);
    // The map may be gone by then if the visitor leaves right away.
    return () => window.clearTimeout(resize);
  }, [route, fromIdx, toIdx]);

  return <div ref={mapElRef} className="w-full h-full" />;
}
