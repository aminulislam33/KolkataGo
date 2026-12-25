import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Crosshair, Loader2, MapPin, Search, X } from 'lucide-react';
import type { CreateReportRequest, LatLng, ReportIssueType, TransitNode } from '../types/transit';
import { api } from '../lib/api';
import { searchKolkataPlaces, type GeocodedPlace } from '../lib/geocode';
import { SubmissionNotice } from './SiteFooter';
import { ISSUE_META, NODE_TYPE_LABEL } from '../lib/format';

export interface ReportDraft {
  edgeIds: string[];
  routeId?: string | null;
  routeName: string;
  corridor: string;
  lat: number;
  lng: number;
}

interface ReportModalProps {
  draft: ReportDraft;
  onClose: () => void;
  onRequestMapPick: () => void;
  pickedCoords: LatLng | null;
  onSubmit: (payload: CreateReportRequest) => Promise<void>;
}

interface CustomLocation {
  name: string;
  subtitle: string;
  lat: number;
  lng: number;
  source: 'typed' | 'gps';
}

const ISSUE_ORDER: ReportIssueType[] = [
  'congestion',
  'waterlogging',
  'roadblock',
  'diversion',
  'service_suspended',
];

export function ReportModal({
  draft,
  onClose,
  onRequestMapPick,
  pickedCoords,
  onSubmit,
}: ReportModalProps) {
  const [issueType, setIssueType] = useState<ReportIssueType>('congestion');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Typed address / shop / landmark search state
  const [locationText, setLocationText] = useState('');
  const [customLoc, setCustomLoc] = useState<CustomLocation | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [locMsg, setLocMsg] = useState<string | null>(null);
  const [nodeSuggestions, setNodeSuggestions] = useState<TransitNode[]>([]);
  const [placeSuggestions, setPlaceSuggestions] = useState<GeocodedPlace[]>([]);
  const [reporterGps, setReporterGps] = useState<LatLng | null>(null);
  const timerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Best-effort silent GPS lookup for "Near scene" verification badge (<= 500 m).
  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => setReporterGps({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => {},
      { enableHighAccuracy: true, timeout: 4500, maximumAge: 60000 }
    );
  }, []);

  // Clear typed location if user explicitly picks a pin on the map afterward.
  useEffect(() => {
    if (pickedCoords) {
      setCustomLoc(null);
      setLocationText('');
      setSearchOpen(false);
      setLocMsg(null);
    }
  }, [pickedCoords]);

  useEffect(() => {
    const q = locationText.trim();
    if (!searchOpen || q.length < 2) {
      setNodeSuggestions([]);
      setPlaceSuggestions([]);
      setSearching(false);
      return;
    }

    if (timerRef.current) window.clearTimeout(timerRef.current);
    abortRef.current?.abort();

    timerRef.current = window.setTimeout(async () => {
      const controller = new AbortController();
      abortRef.current = controller;
      setSearching(true);
      setLocMsg(null);
      try {
        const [nodesRes, placesRes] = await Promise.allSettled([
          api.searchNodes(q, 5),
          searchKolkataPlaces(q, 5, controller.signal),
        ]);
        if (controller.signal.aborted) return;
        setNodeSuggestions(nodesRes.status === 'fulfilled' ? nodesRes.value : []);
        setPlaceSuggestions(placesRes.status === 'fulfilled' ? placesRes.value : []);
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 260);

    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [locationText, searchOpen]);

  function selectPlace(p: GeocodedPlace) {
    setCustomLoc({
      name: p.name,
      subtitle: p.subtitle,
      lat: p.lat,
      lng: p.lng,
      source: 'typed',
    });
    setLocationText(p.name);
    setSearchOpen(false);
    setLocMsg(null);
  }

  function selectNode(n: TransitNode) {
    setCustomLoc({
      name: n.name,
      subtitle: `${NODE_TYPE_LABEL[n.type]} · ${n.zone}`,
      lat: n.lat,
      lng: n.lng,
      source: 'typed',
    });
    setLocationText(n.name);
    setSearchOpen(false);
    setLocMsg(null);
  }

  async function resolveTypedLocation() {
    const q = locationText.trim();
    if (q.length < 2) return;
    if (placeSuggestions.length > 0) {
      selectPlace(placeSuggestions[0]);
      return;
    }
    if (nodeSuggestions.length > 0) {
      selectNode(nodeSuggestions[0]);
      return;
    }
    setSearching(true);
    setLocMsg(null);
    try {
      const [places, nodes] = await Promise.all([
        searchKolkataPlaces(q, 3).catch(() => []),
        api.searchNodes(q, 3).catch(() => []),
      ]);
      if (places.length > 0) {
        selectPlace(places[0]);
      } else if (nodes.length > 0) {
        selectNode(nodes[0]);
      } else {
        setLocMsg(`Couldn’t find “${q}” in Kolkata. Try adding a nearby road or landmark, or pick a pin on the map.`);
      }
    } finally {
      setSearching(false);
    }
  }

  function handleUseGps() {
    if (!navigator.geolocation) {
      setLocMsg('GPS is not supported in this browser.');
      return;
    }
    setLocatingGps(true);
    setLocMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setReporterGps({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setCustomLoc({
          name: 'Current GPS location',
          subtitle: `${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          source: 'gps',
        });
        setLocationText('Current GPS location');
        setSearchOpen(false);
        setLocatingGps(false);
      },
      () => {
        setLocMsg('Could not access GPS location. Try typing the nearby shop or road instead.');
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  }

  const effectiveLat = customLoc?.lat ?? pickedCoords?.lat ?? draft.lat;
  const effectiveLng = customLoc?.lng ?? pickedCoords?.lng ?? draft.lng;
  const usingCustomPoint = Boolean(customLoc || pickedCoords);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        edgeIds: usingCustomPoint ? [] : draft.edgeIds,
        routeId: usingCustomPoint ? null : draft.routeId ?? null,
        routeName: customLoc
          ? customLoc.name
          : pickedCoords
          ? 'Pinned Road Location'
          : draft.routeName,
        corridor: customLoc
          ? customLoc.subtitle || 'Kolkata Street Network'
          : pickedCoords
          ? 'Kolkata Street Network'
          : draft.corridor,
        lat: effectiveLat,
        lng: effectiveLng,
        reporterLat: reporterGps?.lat,
        reporterLng: reporterGps?.lng,
        issueType,
        comment: comment.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit report');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/35 sm:backdrop-blur-[2px] sm:p-4">
      <div className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white shadow-float border border-slate-200 overflow-hidden pb-safe sm:pb-0">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Report a Transit Issue</h2>
              <p className="text-xs text-slate-500">Helps reroute commuters in real time</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto slim-scroll">
          {/* Location section: Type shop/street/stop, use GPS, or pick pin on map */}
          <div className="space-y-2 relative">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">Where is the issue?</label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleUseGps}
                  disabled={locatingGps}
                  className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition"
                >
                  {locatingGps ? (
                    <Loader2 className="w-3 h-3 animate-spin text-blue-600" />
                  ) : (
                    <Crosshair className="w-3 h-3 text-blue-600" />
                  )}
                  GPS
                </button>
                <button
                  type="button"
                  onClick={onRequestMapPick}
                  className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 transition"
                >
                  <MapPin className="w-3 h-3 text-rose-500" />
                  Pick pin
                </button>
              </div>
            </div>

            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={locationText}
                onFocus={() => setSearchOpen(true)}
                onBlur={() => window.setTimeout(() => setSearchOpen(false), 180)}
                onChange={(e) => {
                  setLocationText(e.target.value);
                  setSearchOpen(true);
                  if (customLoc) setCustomLoc(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    resolveTypedLocation();
                  }
                }}
                placeholder="Type shop name, road, landmark or stop..."
                className="w-full rounded-xl bg-slate-50 border border-slate-200 pl-9 pr-16 py-2.5 text-[15px] sm:text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 transition"
              />
              <div className="absolute right-1.5 flex items-center gap-0.5">
                {locationText.trim().length > 1 && !customLoc && (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      resolveTypedLocation();
                    }}
                    className="rounded-lg bg-[#004B8D] text-white px-2 py-1 text-[10px] font-bold hover:bg-[#003a6e] transition"
                  >
                    Find
                  </button>
                )}
                {(locationText || customLoc) && (
                  <button
                    type="button"
                    onClick={() => {
                      setLocationText('');
                      setCustomLoc(null);
                      setNodeSuggestions([]);
                      setPlaceSuggestions([]);
                      setLocMsg(null);
                    }}
                    title="Clear typed location"
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Autocomplete dropdown for shops, addresses, landmarks & transit stops */}
            {searchOpen && (searching || placeSuggestions.length > 0 || nodeSuggestions.length > 0) && (
              <div className="absolute left-0 right-0 top-[76px] z-30 rounded-xl bg-white border border-slate-200 shadow-float max-h-52 overflow-y-auto slim-scroll">
                {searching && (
                  <div className="px-3 py-2 flex items-center gap-2 text-[11px] text-slate-500 border-b border-slate-100">
                    <Loader2 className="w-3 h-3 animate-spin text-[#004B8D]" />
                    Searching shops, streets & stops in Kolkata...
                  </div>
                )}

                {placeSuggestions.length > 0 && (
                  <>
                    <div className="px-3 py-1 bg-blue-50/70 text-[10px] font-bold uppercase tracking-wider text-[#004B8D]">
                      Shops, Streets & Landmarks
                    </div>
                    {placeSuggestions.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectPlace(p);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-blue-50/40 border-b border-slate-100 flex items-start gap-2"
                      >
                        <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 truncate">{p.name}</div>
                          <div className="text-[10px] text-slate-500 truncate">{p.subtitle}</div>
                        </div>
                      </button>
                    ))}
                  </>
                )}

                {nodeSuggestions.length > 0 && (
                  <>
                    <div className="px-3 py-1 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Transit Stops & Hubs
                    </div>
                    {nodeSuggestions.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          selectNode(n);
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-slate-50 border-b border-slate-100 last:border-b-0 flex items-center justify-between gap-2"
                      >
                        <span className="text-xs font-semibold text-slate-800 truncate">{n.name}</span>
                        <span className="text-[10px] text-slate-400 shrink-0">{n.zone}</span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}

            {locMsg && (
              <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-800">
                {locMsg}
              </div>
            )}

            {/* Selected location summary */}
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Selected Location
                </div>
                <div className="text-xs font-semibold text-slate-800 truncate">
                  {customLoc
                    ? `${customLoc.name} (${customLoc.lat.toFixed(4)}, ${customLoc.lng.toFixed(4)})`
                    : pickedCoords
                    ? `Custom pin (${pickedCoords.lat.toFixed(4)}, ${pickedCoords.lng.toFixed(4)})`
                    : draft.routeName}
                </div>
              </div>
              {customLoc && (
                <span className="shrink-0 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  Matched
                </span>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700">What is happening?</label>
            <div className="grid grid-cols-1 gap-1.5">
              {ISSUE_ORDER.map((type) => {
                const meta = ISSUE_META[type];
                const active = issueType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setIssueType(type)}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                      active
                        ? `${meta.bg} ${meta.ring} ring-1 ring-inset`
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <div className={`text-xs font-semibold ${active ? meta.color : 'text-slate-800'}`}>
                        {meta.label}
                      </div>
                      <div className="text-[11px] text-slate-500">{meta.desc}</div>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                        active ? 'border-slate-900 bg-slate-900' : 'border-slate-300'
                      }`}
                    >
                      {active && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700">
              Quick note <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={2}
              maxLength={240}
              placeholder="e.g., Knee-deep water near crossing, buses turning back..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 resize-none"
            />
          </div>

          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <SubmissionNotice>
            Reports are public. If location is allowed, your position is sent to check that you are near the problem, and is not saved.
          </SubmissionNotice>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-60 transition"
            >
              {submitting ? 'Submitting...' : 'Submit Report'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
