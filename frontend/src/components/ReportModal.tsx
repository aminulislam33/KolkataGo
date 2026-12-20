import { useState } from 'react';
import { AlertTriangle, MapPin, X } from 'lucide-react';
import type { CreateReportRequest, LatLng, ReportIssueType } from '../types/transit';
import { ISSUE_META } from '../lib/format';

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

  const effectiveLat = pickedCoords?.lat ?? draft.lat;
  const effectiveLng = pickedCoords?.lng ?? draft.lng;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        edgeIds: pickedCoords ? [] : draft.edgeIds,
        routeId: pickedCoords ? null : draft.routeId ?? null,
        routeName: pickedCoords ? 'Pinned Road Location' : draft.routeName,
        corridor: pickedCoords ? 'Kolkata Street Network' : draft.corridor,
        lat: effectiveLat,
        lng: effectiveLng,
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/35 backdrop-blur-[2px] sm:p-4">
      <div className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white shadow-float border border-slate-200 overflow-hidden pb-safe sm:pb-0">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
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
          <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Location / Line
              </div>
              <div className="text-xs font-semibold text-slate-800 truncate">
                {pickedCoords
                  ? `Custom pin (${pickedCoords.lat.toFixed(4)}, ${pickedCoords.lng.toFixed(4)})`
                  : draft.routeName}
              </div>
            </div>
            <button
              type="button"
              onClick={onRequestMapPick}
              className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 transition"
            >
              <MapPin className="w-3.5 h-3.5 text-rose-500" />
              Pick pin
            </button>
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
