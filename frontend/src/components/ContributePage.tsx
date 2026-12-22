import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { ArrowDown, ArrowRight, ArrowUp, ExternalLink, Loader2, Plus, Trash2 } from 'lucide-react';
import type {
  ContributionKind,
  ContributionRecord,
  DraftStop,
  EnrichContributionResponse,
  NetworkResponse,
  TransportMode,
} from '../types/transit';
import { api } from '../lib/api';
import { buildRouteCatalog } from '../lib/routeCatalog';
import { ReviewListSkeleton, WakingNotice, useSlowLoading } from './Loading';
import { SubmissionNotice } from './SiteFooter';
import { MODE_META, escapeHtml, safeWebUrl } from '../lib/format';

interface ContributePageProps {
  network: NetworkResponse | null;
  onOpenRoutes: () => void;
}

const SOURCE_BADGE: Record<DraftStop['source'], { label: string; cls: string }> = {
  graph: { label: 'In Graph', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  osm: { label: 'OSM Found', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  user: { label: 'User Pin', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  suggested: { label: 'Suggested', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  unresolved: { label: 'Check', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
};

export const KIND_LABELS: Record<ContributionKind, string> = {
  add_route: 'Add Missing Route',
  correct_route: 'Correct Existing Route',
  add_stop: 'Add Bus Stop / Auto Stand',
};

const ZONE_OPTIONS = [
  'Howrah',
  'Central Kolkata',
  'North Kolkata',
  'South Kolkata',
  'South-West Kolkata',
  'East Kolkata',
];

export function ContributePage({ network, onOpenRoutes }: ContributePageProps) {
  const [tab, setTab] = useState<'submit' | 'review'>('submit');

  // Step 1 form state
  const [kind, setKind] = useState<ContributionKind>('add_route');
  const [mode, setMode] = useState<TransportMode>('bus');
  const [selectedExistingId, setSelectedExistingId] = useState('');
  const [routeCode, setRouteCode] = useState('');
  const [routeName, setRouteName] = useState('');
  const [areaHint, setAreaHint] = useState('');
  const [ac, setAc] = useState(false);
  const [bidirectional, setBidirectional] = useState(true);
  const [stopsText, setStopsText] = useState('');
  const [notes, setNotes] = useState('');

  // Step 2 enriched draft preview state
  const [draft, setDraft] = useState<EnrichContributionResponse | null>(null);
  const [enriching, setEnriching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [newStopInput, setNewStopInput] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submittedRecord, setSubmittedRecord] = useState<ContributionRecord | null>(null);

  // Peer review list state
  const [items, setItems] = useState<ContributionRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listFailed, setListFailed] = useState(false);
  const slowList = useSlowLoading(loadingList);
  const [votingId, setVotingId] = useState<string | null>(null);

  const catalog = useMemo(() => buildRouteCatalog(network), [network]);
  const existingRoutes = useMemo(
    () => catalog.filter((r) => r.mode === mode),
    [catalog, mode]
  );

  async function loadContributions() {
    setLoadingList(true);
    try {
      const list = await api.listContributions();
      setItems(list);
      setListFailed(false);
    } catch {
      setListFailed(true);
    } finally {
      setLoadingList(false);
    }
  }

  useEffect(() => {
    loadContributions();
  }, []);

  function handlePickExistingRoute(routeId: string) {
    setSelectedExistingId(routeId);
    const found = catalog.find((r) => r.routeId === routeId);
    if (found) {
      setRouteCode(found.code);
      setRouteName(found.routeName);
      setAc(found.ac);
      setBidirectional(found.isBidirectional);
      setStopsText(found.stops.map((s) => s.name).join(', '));
    }
  }

  async function handleEnrich(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSubmittedRecord(null);
    const stopNames = stopsText
      .split(/[,\n→>]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (stopNames.length === 0) {
      setFeedback({
        type: 'err',
        text:
          kind === 'add_stop'
            ? 'Please enter the missing station, stop, or auto stand name.'
            : 'Please enter at least one or two stop names (comma-separated).',
      });
      return;
    }
    setEnriching(true);
    try {
      const res = await api.enrichContribution({
        kind,
        mode,
        routeId: kind === 'correct_route' ? selectedExistingId || undefined : undefined,
        routeCode: routeCode.trim() || undefined,
        routeName: routeName.trim() || undefined,
        ac,
        bidirectional,
        stopNames,
        areaHint: areaHint.trim() || undefined,
        notes: notes.trim(),
      });
      setDraft(res);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to verify details online.',
      });
    } finally {
      setEnriching(false);
    }
  }

  async function handleConfirmSave() {
    if (!draft) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const saved = await api.createContribution({
        kind: draft.kind,
        mode: draft.mode,
        routeId: draft.kind === 'correct_route' ? draft.routeId : undefined,
        routeCode: draft.routeCode,
        routeName: draft.routeName,
        corridor: draft.corridor,
        zone: draft.zone,
        ac: draft.ac,
        bidirectional: draft.bidirectional,
        stops: draft.stops,
        sources: draft.sources,
        notes: draft.notes,
      });
      setSubmittedRecord(saved);
      setDraft(null);
      setStopsText('');
      setRouteCode('');
      setRouteName('');
      setNotes('');
      await loadContributions();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not submit for peer review.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVote(id: string, vote: 'approve' | 'reject') {
    setVotingId(id);
    setFeedback(null);
    try {
      const res = await api.voteContribution(id, vote);
      await loadContributions();
      setFeedback({
        type: 'ok',
        text:
          vote === 'approve'
            ? `Confirmed (${res.contribution.approvals} so far). A moderator makes the final check before it goes live.`
            : 'Marked as needing correction.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not record vote.',
      });
    } finally {
      setVotingId(null);
    }
  }

  function moveStop(idx: number, dir: -1 | 1) {
    if (!draft) return;
    const next = [...draft.stops];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setDraft({ ...draft, stops: next });
  }

  function removeStop(idx: number) {
    if (!draft) return;
    setDraft({ ...draft, stops: draft.stops.filter((_, i) => i !== idx) });
  }

  function updateStopName(idx: number, name: string) {
    if (!draft) return;
    const next = draft.stops.map((s, i) => (i === idx ? { ...s, name } : s));
    setDraft({ ...draft, stops: next });
  }

  function addDraftStop() {
    if (!draft || !newStopInput.trim()) return;
    const last = draft.stops[draft.stops.length - 1];
    setDraft({
      ...draft,
      stops: [
        ...draft.stops,
        {
          id: null,
          name: newStopInput.trim(),
          lat: last?.lat ?? 22.5726,
          lng: last?.lng ?? 88.3639,
          zone: draft.zone,
          nodeType: last?.nodeType ?? 'bus_stop',
          source: 'user',
          confidence: 0.7,
        },
      ],
    });
    setNewStopInput('');
  }

  const pendingItems = items.filter((i) => i.status === 'pending_review');
  const approvedItems = items.filter((i) => i.status === 'approved');

  return (
    <div className="min-h-[calc(100dvh-4rem)] bg-[#F6F9FC]">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        {/* Heading */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-[0.16em] text-[#009B5D]">
              Community Transit Database
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0B2D4D] mt-1">
              Add, Correct & Review Routes
            </h1>
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
              Submit whatever partial details you know — Kolkata Go checks OpenStreetMap & Wikipedia
              to fill missing zones, coordinates, and stops, and shows you a preview to confirm.
              Commuters then review it, and a <strong>moderator approves</strong> it before it goes live.
            </p>
          </div>
          <button
            onClick={onOpenRoutes}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-full bg-white border border-slate-200 hover:border-[#004B8D]/40 text-slate-700 hover:text-[#004B8D] px-4 py-2 text-xs font-bold transition"
          >
            Browse Live Routes
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Main Tabs */}
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setTab('submit')}
            className={`shrink-0 px-4 py-2 rounded-full text-xs sm:text-sm font-bold transition ${
              tab === 'submit'
                ? 'bg-[#0B2D4D] text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-600 hover:text-[#004B8D]'
            }`}
          >
            Submit / Correct
          </button>
          <button
            onClick={() => {
              setTab('review');
              loadContributions();
            }}
            className={`shrink-0 px-4 py-2 rounded-full text-xs sm:text-sm font-bold transition inline-flex items-center gap-2 ${
              tab === 'review'
                ? 'bg-[#0B2D4D] text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-600 hover:text-[#004B8D]'
            }`}
          >
            Peer Review Queue
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                tab === 'review' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
              }`}
            >
              {pendingItems.length}
            </span>
          </button>
        </div>

        {feedback && (
          <div
            className={`rounded-2xl border px-4 py-3 text-xs sm:text-sm font-medium ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {tab === 'submit' ? (
          submittedRecord ? (
            <div className="rounded-2xl bg-white border border-emerald-200 shadow-card p-6 space-y-4">
              <div className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-bold text-amber-800">
                Currently Under Peer Review (0 / {submittedRecord.confirmThreshold} confirmations)
              </div>
              <h2 className="text-xl font-extrabold text-[#0B2D4D]">
                Thank you! “{submittedRecord.routeName}” has been saved for review.
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Your submission is now visible in the <strong>Peer Review Queue</strong>. Once
                commuters have reviewed it and a <strong>moderator approves</strong> it, it will be
                added to the live Kolkata Go routing graph.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  onClick={() => {
                    setSubmittedRecord(null);
                    setTab('review');
                  }}
                  className="rounded-xl bg-[#004B8D] hover:bg-[#003a6e] text-white px-5 py-2.5 text-xs font-bold transition"
                >
                  View in Peer Review Queue
                </button>
                <button
                  onClick={() => setSubmittedRecord(null)}
                  className="rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 px-5 py-2.5 text-xs font-bold transition"
                >
                  Add Another
                </button>
              </div>
            </div>
          ) : draft ? (
            /* STEP 2: Preview & Confirm / Edit Enriched Draft */
            <div className="rounded-2xl bg-white border border-slate-200 shadow-float overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-[#F6F9FC]">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#004B8D]">
                    Step 2 of 2 · Confirm Before Saving
                  </div>
                  <h2 className="text-lg font-extrabold text-[#0B2D4D]">
                    Verify Auto-Completed Information
                  </h2>
                </div>
                <span className="rounded-full bg-white border border-slate-200 px-3 py-1 text-xs font-bold text-slate-700">
                  Confidence: {draft.confidenceScore}%
                </span>
              </div>

              <div className="p-5 space-y-5">
                {draft.warnings.length > 0 && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1 text-xs text-amber-900">
                    {draft.warnings.map((w, i) => (
                      <div key={i}>• {w}</div>
                    ))}
                  </div>
                )}

                {/* Editable Metadata */}
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      {draft.kind === 'add_stop' ? 'Stop / Auto Stand Name' : 'Route Name'}
                    </label>
                    <input
                      value={draft.routeName}
                      onChange={(e) => setDraft({ ...draft, routeName: e.target.value })}
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-900 focus:bg-white focus:outline-none focus:border-[#004B8D]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      Kolkata Zone (auto-inferred)
                    </label>
                    <select
                      value={draft.zone}
                      onChange={(e) => setDraft({ ...draft, zone: e.target.value })}
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-900 focus:bg-white focus:outline-none focus:border-[#004B8D]"
                    >
                      {ZONE_OPTIONS.map((z) => (
                        <option key={z} value={z}>
                          {z}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Live Leaflet Preview Map */}
                {draft.stops.length > 0 && <DraftPreviewMap stops={draft.stops} mode={draft.mode} />}

                {/* Editable Stops List */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Stops ({draft.stops.length}) — Edit, Remove, or Reorder
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {draft.stops.map((s, idx) => {
                      const badge = SOURCE_BADGE[s.source];
                      return (
                        <div
                          key={`${idx}-${s.source}`}
                          className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                        >
                          <span className="text-[11px] font-bold text-slate-400 w-5 text-center shrink-0">
                            {idx + 1}
                          </span>
                          <input
                            value={s.name}
                            onChange={(e) => updateStopName(idx, e.target.value)}
                            className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none focus:bg-white focus:px-2 rounded"
                          />
                          <span
                            className={`hidden sm:inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => moveStop(idx, -1)}
                              disabled={idx === 0}
                              className="p-1 text-slate-400 hover:text-slate-800 disabled:opacity-30"
                              title="Move up"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveStop(idx, 1)}
                              disabled={idx === draft.stops.length - 1}
                              className="p-1 text-slate-400 hover:text-slate-800 disabled:opacity-30"
                              title="Move down"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeStop(idx)}
                              className="p-1 text-slate-400 hover:text-rose-600"
                              title="Remove stop"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {draft.kind !== 'add_stop' && (
                    <div className="flex gap-2 pt-1">
                      <input
                        value={newStopInput}
                        onChange={(e) => setNewStopInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addDraftStop();
                          }
                        }}
                        placeholder="Add a missing stop manually..."
                        className="flex-1 rounded-xl bg-white border border-slate-200 px-3 py-2 text-xs font-medium focus:outline-none focus:border-[#004B8D]"
                      />
                      <button
                        type="button"
                        onClick={addDraftStop}
                        className="inline-flex items-center gap-1 rounded-xl bg-slate-100 hover:bg-slate-200 px-3.5 py-2 text-xs font-bold text-slate-700"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add
                      </button>
                    </div>
                  )}
                </div>

                {/* Internet Verification Sources */}
                {draft.sources.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Verification References Found Online
                    </div>
                    <div className="space-y-1.5">
                      {draft.sources.map((src, i) => (
                        <a
                          key={i}
                          href={safeWebUrl(src.url)}
                          target="_blank"
                          rel="noreferrer"
                          className="block rounded-xl border border-slate-200 bg-white hover:bg-blue-50/40 px-3.5 py-2 transition"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#004B8D]">
                            <span className="truncate">{src.title}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </div>
                          {src.snippet && (
                            <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                              {src.snippet}
                            </p>
                          )}
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                <SubmissionNotice>Your submission will be public.</SubmissionNotice>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setDraft(null)}
                    className="rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 px-4 py-2.5 text-xs font-bold transition"
                  >
                    ← Edit Details
                  </button>
                  <button
                    type="button"
                    disabled={submitting || draft.stops.length === 0}
                    onClick={handleConfirmSave}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#009B5D] hover:bg-[#007f4c] disabled:opacity-60 text-white px-6 py-2.5 text-xs sm:text-sm font-bold shadow-sm transition"
                  >
                    {submitting ? 'Submitting...' : 'Confirm & Submit for Peer Review'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* STEP 1: Partial User Input Form */
            <form
              onSubmit={handleEnrich}
              className="rounded-2xl bg-white border border-slate-200 shadow-card p-5 sm:p-6 space-y-5"
            >
              {/* Contribution Kind */}
              <div className="grid sm:grid-cols-3 gap-2">
                {(['add_route', 'correct_route', 'add_stop'] as ContributionKind[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKind(k)}
                    className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition text-center ${
                      kind === k
                        ? 'bg-[#004B8D] text-white border-[#004B8D]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {KIND_LABELS[k]}
                  </button>
                ))}
              </div>

              {/* Transport Mode (Bus & Auto only — Metro and Suburban Rail are static & verified) */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">Transport Mode</label>
                <div className="flex flex-wrap gap-2">
                  {(['bus', 'auto'] as TransportMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setMode(m);
                        setSelectedExistingId('');
                      }}
                      className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
                        mode === m
                          ? 'bg-[#0B2D4D] text-white border-[#0B2D4D]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {MODE_META[m].label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500">
                  Metro and Suburban Rail are static and already verified — only Bus and Auto accept community updates.
                </p>
              </div>

              {/* Existing Route Picker for Corrections */}
              {kind === 'correct_route' && (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700">
                    Which route needs correction?
                  </label>
                  <select
                    value={selectedExistingId}
                    onChange={(e) => handlePickExistingRoute(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:border-[#004B8D]"
                  >
                    <option value="">Select an existing route...</option>
                    {existingRoutes.map((r) => (
                      <option key={r.routeId} value={r.routeId}>
                        {r.code} — {r.routeName}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {kind !== 'add_stop' && (
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Route Number / Code <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <input
                      value={routeCode}
                      onChange={(e) => setRouteCode(e.target.value)}
                      placeholder="e.g., 234, AC-4B, S-112"
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[15px] sm:text-sm font-medium focus:bg-white focus:outline-none focus:border-[#004B8D]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Route Name <span className="font-normal text-slate-400">(optional — auto-filled)</span>
                    </label>
                    <input
                      value={routeName}
                      onChange={(e) => setRouteName(e.target.value)}
                      placeholder="Leave blank to auto-generate"
                      className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[15px] sm:text-sm font-medium focus:bg-white focus:outline-none focus:border-[#004B8D]"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  {kind === 'add_stop'
                    ? 'Missing Bus Stop / Auto Stand Name'
                    : 'Stops You Know (comma-separated — partial list is OK!)'}
                </label>
                <textarea
                  value={stopsText}
                  onChange={(e) => setStopsText(e.target.value)}
                  rows={kind === 'add_stop' ? 1 : 3}
                  placeholder={
                    kind === 'add_stop'
                      ? 'e.g., Kona Expressway Crossing or Ballygunge Auto Stand'
                      : 'e.g., Howrah, Esplanade, Gariahat, Garia — we’ll search OSM & fill missing details!'
                  }
                  className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[15px] sm:text-sm font-medium focus:bg-white focus:outline-none focus:border-[#004B8D] resize-none"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Area / Zone Hint <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <input
                    value={areaHint}
                    onChange={(e) => setAreaHint(e.target.value)}
                    placeholder="e.g., Barasat, Behala, Howrah"
                    className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[15px] sm:text-sm font-medium focus:bg-white focus:outline-none focus:border-[#004B8D]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Notes / Source <span className="font-normal text-slate-400">(optional)</span>
                  </label>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g., Seen operating daily via EM Bypass"
                    className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[15px] sm:text-sm font-medium focus:bg-white focus:outline-none focus:border-[#004B8D]"
                  />
                </div>
              </div>

              {kind !== 'add_stop' && mode === 'bus' && (
                <div className="flex flex-wrap gap-4 text-xs font-semibold text-slate-700">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ac}
                      onChange={(e) => setAc(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    AC Service
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bidirectional}
                      onChange={(e) => setBidirectional(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Both directions (two-way)
                  </label>
                </div>
              )}

              <button
                type="submit"
                disabled={enriching}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#004B8D] hover:bg-[#003a6e] disabled:opacity-60 text-white px-6 py-3 text-sm font-bold shadow-sm transition"
              >
                {enriching ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Searching OpenStreetMap & Wikipedia...
                  </>
                ) : (
                  <>
                    Verify Online & Preview
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )
        ) : (
          /* PEER REVIEW QUEUE */
          <div className="space-y-6">
            {loadingList && items.length === 0 ? (
              <>
                {slowList && <WakingNotice />}
                <ReviewListSkeleton />
              </>
            ) : listFailed && items.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center space-y-3">
                <p className="text-sm font-bold text-slate-800">Could not load the submissions</p>
                <button
                  onClick={loadContributions}
                  className="rounded-full bg-[#004B8D] hover:bg-[#003a6e] text-white px-5 py-2.5 text-xs font-bold transition"
                >
                  Try again
                </button>
              </div>
            ) : pendingItems.length === 0 ? (
              <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-8 text-center space-y-1.5">
                <div className="text-sm font-bold text-slate-800">No submissions waiting review</div>
                <p className="text-xs text-slate-500">
                  Be the first to suggest a missing bus route, stop, or auto stand!
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {pendingItems.map((item) => {
                  const pct = Math.min(
                    100,
                    Math.round((item.approvals / item.confirmThreshold) * 100)
                  );
                  return (
                    <div
                      key={item.id}
                      className="rounded-2xl bg-white border border-slate-200 shadow-card p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="rounded-md px-2 py-0.5 text-[10px] font-extrabold text-white"
                              style={{ backgroundColor: MODE_META[item.mode].color }}
                            >
                              {MODE_META[item.mode].label}
                            </span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                              {KIND_LABELS[item.kind]}
                            </span>
                            <span className="text-[11px] font-medium text-slate-500">
                              {item.zone}
                            </span>
                          </div>
                          <h3 className="text-base font-extrabold text-[#0B2D4D]">
                            {item.routeName}
                          </h3>
                        </div>
                        <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 shrink-0">
                          Under Peer Review
                        </span>
                      </div>

                      <div className="text-xs text-slate-600 leading-relaxed">
                        {item.stops.map((s) => s.name).join(' → ')}
                      </div>

                      {item.notes && (
                        <p className="text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-1.5 border border-slate-100">
                          “{item.notes}”
                        </p>
                      )}

                      {item.sources.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {item.sources.slice(0, 3).map((src, i) => (
                            <a
                              key={i}
                              href={safeWebUrl(src.url)}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#004B8D] hover:underline"
                            >
                              {src.title}
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ))}
                        </div>
                      )}

                      {/* Progress Bar */}
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-semibold text-slate-500">
                          <span>
                            {item.approvals} / {item.confirmThreshold} confirmations before moderator approval
                          </span>
                          <span>{item.rejections} disputed</span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#009B5D] transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex gap-2 pt-1">
                        <button
                          disabled={votingId === item.id}
                          onClick={() => handleVote(item.id, 'approve')}
                          className="flex-1 rounded-xl bg-[#009B5D] hover:bg-[#007f4c] disabled:opacity-60 text-white py-2 text-xs font-bold transition"
                        >
                          Confirm Accurate
                        </button>
                        <button
                          disabled={votingId === item.id}
                          onClick={() => handleVote(item.id, 'reject')}
                          className="flex-1 rounded-xl bg-white border border-slate-200 hover:bg-rose-50 hover:border-rose-200 hover:text-rose-700 disabled:opacity-60 text-slate-700 py-2 text-xs font-bold transition"
                        >
                          Needs Correction
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {approvedItems.length > 0 && (
              <div className="space-y-2.5 pt-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Approved & Live in Kolkata Go ({approvedItems.length})
                </h3>
                {approvedItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl bg-white border border-emerald-200 px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">
                        {item.routeName}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {item.zone} · {item.stops.length} stops · Confirmed by {item.approvals} peers
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                      Live
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function DraftPreviewMap({ stops, mode }: { stops: DraftStop[]; mode: TransportMode }) {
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
