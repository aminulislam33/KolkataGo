import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { DraftStop, TransportMode } from '../types/transit';
import { MODE_META, escapeHtml } from '../lib/format';

export default function DraftPreviewMap({ stops, mode }: { stops: DraftStop[]; mode: TransportMode }) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const groupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!elRef.current || mapRef.current) return;
    const map = L.map(elRef.current, { zoomControl: true }).setView([22.5653, 88.36], 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);
    mapRef.current = map;
    groupRef.current = L.layerGroup().addTo(map);
    return () => {
      map.remove();
      mapRef.current = null;
      groupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = groupRef.current;
    if (!map || !group) return;
    group.clearLayers();
    const color = MODE_META[mode].color;
    const pts: [number, number][] = stops.map((s) => [s.lat, s.lng]);
    if (pts.length > 1) {
      L.polyline(pts, { color, weight: 4, dashArray: '6, 6', opacity: 0.9 }).addTo(group);
    }
    stops.forEach((s, i) => {
      L.circleMarker([s.lat, s.lng], {
        radius: i === 0 || i === stops.length - 1 ? 6.5 : 4.5,
        color: s.source === 'unresolved' ? '#e11d48' : color,
        weight: 2,
        fillColor: s.source === 'suggested' ? '#f5b700' : '#ffffff',
        fillOpacity: 1,
      })
        .bindTooltip(`${i + 1}. ${escapeHtml(s.name)}`, { direction: 'top', offset: [0, -6] })
        .addTo(group);
    });
    if (pts.length === 1) {
      map.setView(pts[0], 15, { animate: false });
    } else if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), { padding: [26, 26], maxZoom: 15, animate: false });
    }
    const resize = window.setTimeout(() => map.invalidateSize(), 60);
    // The map may be gone by then if the visitor leaves right away.
    return () => window.clearTimeout(resize);
  }, [stops, mode]);

  return (
    <div className="h-52 sm:h-60 rounded-xl overflow-hidden border border-slate-200 relative z-0">
      <div ref={elRef} className="w-full h-full" />
    </div>
  );
}
