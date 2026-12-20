import { CheckCircle2, Clock, ThumbsUp, X } from 'lucide-react';
import type { ConditionsResponse, TrafficScenario, TransitReport } from '../types/transit';
import { ISSUE_META, timeAgo, timeRemaining } from '../lib/format';

interface ConditionsDrawerProps {
  conditions: ConditionsResponse | null;
  busyScenario: boolean;
  onClose: () => void;
  onSelectScenario: (scenario: TrafficScenario) => void;
  onUpvote: (report: TransitReport) => void;
  onResolve: (report: TransitReport) => void;
  onOpenReportModal: () => void;
}

const SCENARIO_DOT: Record<TrafficScenario, string> = {
  normal: 'bg-emerald-500',
  office_peak: 'bg-amber-500',
  heavy_monsoon: 'bg-sky-500',
  night_sparse: 'bg-slate-400',
};

export function ConditionsDrawer({
  conditions,
  busyScenario,
  onClose,
  onSelectScenario,
  onUpvote,
  onResolve,
  onOpenReportModal,
}: ConditionsDrawerProps) {
  return (
    <div className="fixed inset-x-3 top-14 bottom-3 md:left-auto md:top-16 md:right-4 md:bottom-4 z-40 md:w-[360px] flex flex-col rounded-2xl bg-white/96 backdrop-blur-md border border-slate-200 shadow-float overflow-hidden pb-safe md:pb-0">
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-100">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Live Traffic & Advisories</h2>
          <p className="text-[11px] text-slate-500">
            Adjust conditions or verify commuter reports
          </p>
        </div>
        <button
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto slim-scroll p-4 space-y-5">
        {/* Scenario Switcher */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              City Conditions
            </span>
            {conditions && (
              <span className="text-[11px] font-medium text-slate-500">
                {conditions.congestedEdgesCount + conditions.divertedEdgesCount} delayed ·{' '}
                {conditions.suspendedEdgesCount} suspended
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2">
            {(conditions?.scenarios || []).map((s) => {
              const active = conditions?.scenario === s.id;
              return (
                <button
                  key={s.id}
                  disabled={busyScenario}
                  onClick={() => onSelectScenario(s.id)}
                  className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                      : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`mt-1.5 h-2.5 w-2.5 rounded-full shrink-0 ${SCENARIO_DOT[s.id]}`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">{s.label}</div>
                    <div
                      className={`text-[11px] mt-0.5 leading-snug ${
                        active ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      {s.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Crowdsourced Reports */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Commuter Reports ({conditions?.activeReports.length ?? 0})
            </span>
            <button
              onClick={onOpenReportModal}
              className="text-[11px] font-semibold text-blue-600 hover:text-blue-700"
            >
              + New report
            </button>
          </div>

          {!conditions || conditions.activeReports.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center">
              <div className="text-xs font-semibold text-slate-700">All corridors clear</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                No active commuter disruptions right now.
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {conditions.activeReports.map((report) => {
                const meta = ISSUE_META[report.issueType];
                return (
                  <div
                    key={report.id}
                    className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${meta.bg} ${meta.color} ${meta.ring}`}
                      >
                        {meta.label}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                        <Clock className="w-3 h-3" />
                        {timeAgo(report.createdAt)} · {timeRemaining(report.expiresAt)}
                      </span>
                    </div>

                    <div>
                      <div className="text-xs font-semibold text-slate-900">{report.routeName}</div>
                      <div className="text-[11px] text-slate-500">{report.corridor}</div>
                      {report.comment && (
                        <p className="text-[11px] text-slate-700 mt-1 leading-snug bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-100">
                          “{report.comment}”
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        onClick={() => onUpvote(report)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 py-1.5 text-[11px] font-semibold text-slate-700 transition"
                      >
                        <ThumbsUp className="w-3 h-3" />
                        Still here ({1 + report.upvotes})
                      </button>
                      <button
                        onClick={() => onResolve(report)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 py-1.5 text-[11px] font-semibold text-emerald-700 transition"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Clear now
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
