import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Flag,
  Footprints,
  Loader2,
  Luggage,
  ShieldCheck,
  Snowflake,
  TrainFront,
} from 'lucide-react';
import type { RailTrainSummary, RouteLeg, RouteOption } from '../types/transit';
import { api } from '../lib/api';
import { formatDistance, formatDuration, formatFare, MODE_META } from '../lib/format';
import type { ReportDraft } from './ReportModal';

interface ItineraryDrawerProps {
  route: RouteOption;
  departAtIst?: string;
  dayOfWeek?: number;
  highlightedLegIndex: number | null;
  onHighlightLeg: (index: number | null) => void;
  onBack: () => void;
  onReportLeg: (draft: ReportDraft) => void;
}

export function ItineraryDrawer({
  route,
  departAtIst,
  dayOfWeek,
  highlightedLegIndex,
  onHighlightLeg,
  onBack,
  onReportLeg,
}: ItineraryDrawerProps) {
  const [expandedLegs, setExpandedLegs] = useState<Record<number, boolean>>({});
  const [openTrainsLeg, setOpenTrainsLeg] = useState<Record<number, boolean>>({});
  const [legTrains, setLegTrains] = useState<Record<number, RailTrainSummary[]>>({});
  const [loadingTrains, setLoadingTrains] = useState<Record<number, boolean>>({});
  const [trainErrors, setTrainErrors] = useState<Record<number, string>>({});

  async function toggleNextTrains(idx: number, leg: RouteLeg) {
    const nextOpen = !openTrainsLeg[idx];
    setOpenTrainsLeg((prev) => ({ ...prev, [idx]: nextOpen }));
    if (!nextOpen || legTrains[idx]) return;

    setLoadingTrains((prev) => ({ ...prev, [idx]: true }));
    setTrainErrors((prev) => ({ ...prev, [idx]: '' }));
    try {
      const res = await api.getRailTrains({
        from: leg.from.id,
        to: leg.to.id,
        day: dayOfWeek,
        after: leg.nextDeparture || departAtIst,
        limit: 5,
      });
      setLegTrains((prev) => ({ ...prev, [idx]: res.trains }));
    } catch {
      setTrainErrors((prev) => ({ ...prev, [idx]: 'Could not load upcoming trains.' }));
    } finally {
      setLoadingTrains((prev) => ({ ...prev, [idx]: false }));
    }
  }

  function toggleStops(idx: number) {
    setExpandedLegs((prev) => ({ ...prev, [idx]: !prev[idx] }));
  }

  function handleReportClick(leg: RouteLeg) {
    const mid = leg.polyline[Math.floor(leg.polyline.length / 2)] || leg.from;
    onReportLeg({
      edgeIds: leg.edgeIds,
      routeId: leg.routeId,
      routeName: leg.routeName,
      corridor: leg.corridor,
      lat: mid.lat,
      lng: mid.lng,
    });
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2.5 bg-white">
        <button
          onClick={onBack}
          className="p-1.5 -ml-1 rounded-lg text-slate-600 hover:bg-slate-100 transition"
          title="Back to route options"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold text-slate-900 truncate">{route.label}</div>
          <div className="text-[11px] text-slate-500">
            {formatDuration(route.totalTimeMin)} · {formatFare(route.totalFareInr)} ·{' '}
            {formatDistance(route.totalDistanceKm)}
          </div>
        </div>
        {highlightedLegIndex !== null && (
          <button
            type="button"
            onClick={() => onHighlightLeg(null)}
            className="shrink-0 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-1 text-[10px] font-bold text-[#004B8D] hover:bg-blue-100 transition"
          >
            Full route
          </button>
        )}
      </div>

      {/* Summary metrics bar */}
      <div className="px-4 py-3 bg-slate-50/90 border-b border-slate-100 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {route.badges.map((b) => (
            <span
              key={b}
              className="rounded-full bg-slate-900 text-white px-2 py-0.5 text-[10px] font-semibold"
            >
              {b}
            </span>
          ))}
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold border ${
              route.reliabilityPct >= 82
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : route.reliabilityPct >= 64
                ? 'bg-amber-50 text-amber-700 border-amber-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            <ShieldCheck className="w-3 h-3" />
            {route.reliabilityPct}% reliable
          </span>
          {route.acSharePct >= 40 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 text-sky-700 border border-sky-200 px-2 py-0.5 text-[10px] font-semibold">
              <Snowflake className="w-3 h-3" />
              {route.acSharePct}% AC
            </span>
          )}
          {route.luggageFriendly && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 text-[10px] font-semibold">
              <Luggage className="w-3 h-3" />
              Luggage OK
            </span>
          )}
        </div>
        <p className="text-[11px] text-slate-600 leading-relaxed">{route.tradeOffSummary}</p>
      </div>

      {/* Step-by-step legs */}
      <div className="flex-1 overflow-y-auto slim-scroll p-4 space-y-1">
        {route.legs.map((leg, idx) => {
          const isWalk = leg.mode === 'walk';
          const modeMeta = MODE_META[leg.mode];
          const color = leg.lineColor || modeMeta.color;
          const expanded = Boolean(expandedLegs[idx]);
          const hasMidStops = leg.stops.length > 2;
          const delay = Math.max(0, Math.round(leg.liveTimeMin - leg.baseTimeMin));
          const isHighlighted = highlightedLegIndex === idx;
          const isDimmed = highlightedLegIndex !== null && !isHighlighted;

          return (
            <div key={`${leg.routeId}-${idx}`} className="flex gap-3">
              {/* Vertical timeline line */}
              <div className="flex flex-col items-center w-5 shrink-0 pt-1">
                <div
                  className={`w-3 h-3 rounded-full border-2 bg-white shrink-0 transition-transform ${
                    isHighlighted ? 'scale-125 ring-2 ring-blue-200' : ''
                  }`}
                  style={{ borderColor: color }}
                />
                <div
                  className={`w-[3px] flex-1 my-1 rounded-full min-h-[28px] transition-opacity ${
                    isDimmed ? 'opacity-30' : 'opacity-100'
                  }`}
                  style={{
                    background: isWalk
                      ? 'repeating-linear-gradient(to bottom, #94a3b8 0, #94a3b8 4px, transparent 4px, transparent 8px)'
                      : color,
                  }}
                />
                {idx === route.legs.length - 1 && (
                  <div className="w-3 h-3 rounded-full bg-rose-600 border-2 border-white shadow shrink-0" />
                )}
              </div>

              {/* Leg details card (tap to zoom & highlight on map) */}
              <div className="flex-1 pb-3 min-w-0">
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => onHighlightLeg(isHighlighted ? null : idx)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onHighlightLeg(isHighlighted ? null : idx);
                    }
                  }}
                  title={isHighlighted ? 'Tap to show full route' : 'Tap to highlight & zoom on map'}
                  className={`rounded-xl px-2.5 py-2 -mx-2.5 cursor-pointer transition-all ${
                    isHighlighted
                      ? 'bg-blue-50/75 ring-1 ring-blue-400/70'
                      : isDimmed
                      ? 'opacity-55 hover:opacity-90 hover:bg-slate-50'
                      : 'hover:bg-slate-50'
                  }`}
                >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 leading-snug">
                      {leg.from.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span
                        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold text-white"
                        style={{ backgroundColor: color }}
                      >
                        {isWalk ? (
                          <>
                            <Footprints className="w-3 h-3" />
                            Walk
                          </>
                        ) : (
                          leg.routeName
                        )}
                      </span>
                      {leg.ac && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-sky-600">
                          <Snowflake className="w-3 h-3" />
                          AC
                        </span>
                      )}
                      <span className="text-[11px] text-slate-500">
                        {formatDuration(leg.liveTimeMin)}
                      </span>
                      {leg.waitTimeMin >= 1 && (
                        <span className="text-[10px] text-slate-400">
                          (+{Math.round(leg.waitTimeMin)}m wait)
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-semibold text-slate-800">
                      {isWalk ? formatDistance(leg.distanceKm) : formatFare(leg.fareInr)}
                    </div>
                    {!isWalk && (
                      <div className="text-[10px] text-slate-400">
                        {formatDistance(leg.distanceKm)}
                      </div>
                    )}
                  </div>
                </div>

                {/* Real suburban railway timetable details */}
                {leg.trainNo && (
                  <div className="mt-2 rounded-lg bg-indigo-50 border border-indigo-200 px-2.5 py-2 text-[11px] text-indigo-950 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-bold">
                        Train #{leg.trainNo}{' '}
                        {leg.nextDeparture && leg.arrivalTime && (
                          <span className="font-semibold text-indigo-700">
                            · Dep {leg.nextDeparture} → Arr {leg.arrivalTime}
                          </span>
                        )}
                      </span>
                      {leg.daysLabel && (
                        <span className="rounded-full bg-white border border-indigo-200 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                          {leg.daysLabel}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-indigo-800">
                      {leg.trainName && <span className="truncate">{leg.trainName}</span>}
                      {leg.isGalloping && (
                        <span className="rounded bg-indigo-600 text-white px-1.5 py-0.5 font-semibold">
                          Galloping
                        </span>
                      )}
                      {leg.ladiesSpecial && (
                        <span className="rounded bg-pink-600 text-white px-1.5 py-0.5 font-semibold">
                          Ladies Special
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleNextTrains(idx, leg);
                      }}
                      className="mt-1 inline-flex items-center gap-1 rounded-md bg-white border border-indigo-200 hover:border-indigo-400 px-2 py-1 text-[10px] font-bold text-indigo-700 transition"
                    >
                      <TrainFront className="w-3 h-3" />
                      {openTrainsLeg[idx] ? 'Hide upcoming trains' : 'Next 5 trains'}
                      {openTrainsLeg[idx] ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                    {openTrainsLeg[idx] && (
                      <div className="mt-1.5 rounded-md bg-white border border-indigo-100 divide-y divide-indigo-50 overflow-hidden">
                        {loadingTrains[idx] && (
                          <div className="px-2.5 py-2 flex items-center gap-1.5 text-[10px] text-indigo-600">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Loading schedule...
                          </div>
                        )}
                        {!loadingTrains[idx] && trainErrors[idx] && (
                          <div className="px-2.5 py-2 text-[10px] text-rose-600">
                            {trainErrors[idx]}
                          </div>
                        )}
                        {!loadingTrains[idx] && !trainErrors[idx] && (legTrains[idx]?.length ?? 0) === 0 && (
                          <div className="px-2.5 py-2 text-[10px] text-slate-500">
                            No more scheduled trains listed for this segment today.
                          </div>
                        )}
                        {!loadingTrains[idx] &&
                          (legTrains[idx] ?? []).map((t) => (
                            <div
                              key={`${t.trainNo}-${t.depTime}`}
                              className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px]"
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 truncate">
                                  #{t.trainNo}{' '}
                                  <span className="font-semibold text-indigo-700">
                                    {t.depTime} → {t.arrTime}
                                  </span>
                                </div>
                                <div className="text-slate-500 truncate">{t.name}</div>
                              </div>
                              <div className="shrink-0 flex items-center gap-1">
                                {t.isGalloping && (
                                  <span className="rounded bg-indigo-100 text-indigo-700 px-1 py-0.5 font-semibold">
                                    Fast
                                  </span>
                                )}
                                {t.ladiesSpecial && (
                                  <span className="rounded bg-pink-100 text-pink-700 px-1 py-0.5 font-semibold">
                                    Ladies
                                  </span>
                                )}
                                {t.ac && (
                                  <span className="rounded bg-sky-100 text-sky-700 px-1 py-0.5 font-semibold">
                                    AC
                                  </span>
                                )}
                                <span className="text-slate-400 font-semibold">
                                  {t.durationMin}m
                                </span>
                              </div>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Live disruption / advisory */}
                {(delay >= 2 || leg.advisories.length > 0) && (
                  <div className="mt-2 rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <div className="text-[11px] text-amber-800 leading-snug">
                      {delay >= 2 && <span className="font-semibold">+{delay} min live delay. </span>}
                      {leg.advisories.join(' · ')}
                    </div>
                  </div>
                )}

                {/* Expandable intermediate stops + Report Issue button */}
                {!isWalk && (
                  <div className="mt-2 flex items-center justify-between gap-2">
                    {hasMidStops ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleStops(idx);
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 transition"
                      >
                        {expanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        {leg.stopCount} stop{leg.stopCount === 1 ? '' : 's'}
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">1 stop</span>
                    )}

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleReportClick(leg);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-rose-600 transition"
                    >
                      <Flag className="w-3 h-3" />
                      Report issue
                    </button>
                  </div>
                )}

                {expanded && hasMidStops && (
                  <div className="mt-1.5 pl-2 border-l-2 border-slate-200 space-y-1">
                    {leg.stops.slice(1, -1).map((stop) => (
                      <div key={stop.id} className="text-[11px] text-slate-500">
                        {stop.name}
                      </div>
                    ))}
                  </div>
                )}
                </div>

                {idx === route.legs.length - 1 && (
                  <div className="mt-2.5 text-xs font-bold text-slate-900">{leg.to.name}</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
