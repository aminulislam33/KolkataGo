import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

/** Normal loads finish well within this, even on slow phones. */
const SLOW_AFTER_MS = 5000;

/** True once something has been loading unusually long, typically because the server was asleep. */
export function useSlowLoading(loading: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!loading) return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [loading]);
  return slow;
}

export function WakingNotice() {
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm text-amber-900"
    >
      <Loader2 className="w-4 h-4 mt-0.5 shrink-0 animate-spin" />
      <p>
        <strong>The server is waking up.</strong> This can take up to a minute. The page will load
        by itself.
      </p>
    </div>
  );
}

/** Small sign over the planner map while the routes are still missing from it. */
export function MapLoadingPill({ slow }: { slow: boolean }) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-full bg-white/95 border border-slate-200 shadow-card px-4 py-2 text-xs font-semibold text-slate-700 whitespace-nowrap"
    >
      <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-[#004B8D]" />
      {slow ? 'Server is waking up, up to a minute…' : 'Loading routes…'}
    </div>
  );
}

function Bone({ className }: { className: string }) {
  return <div className={`rounded-md bg-slate-200/80 ${className}`} />;
}

const PULSE = 'animate-pulse motion-reduce:animate-none';

/** Mirrors the route list, detail pane and, for Metro, the line tiles of the directory. */
export function DirectorySkeleton({ withLineTiles }: { withLineTiles: boolean }) {
  return (
    <div role="status" aria-label="Loading routes" className={`space-y-6 ${PULSE}`}>
      {withLineTiles && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="rounded-2xl bg-white border border-slate-200 p-4">
              <Bone className="h-1.5 w-10 mb-3" />
              <Bone className="h-4 w-20" />
              <Bone className="h-3 w-28 mt-2" />
            </div>
          ))}
        </div>
      )}
      <div className="grid lg:grid-cols-[400px_1fr] gap-5 items-start">
        <div className="space-y-2 pr-1">
          <Bone className="h-3 w-28 mb-2 ml-1" />
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="rounded-2xl bg-white border border-slate-200 p-3.5">
              <div className="flex items-center gap-2">
                <Bone className="h-5 w-9" />
                <Bone className="h-3.5 w-3/5" />
              </div>
              <Bone className="h-3 w-2/5 mt-2.5" />
              <Bone className="h-3 w-3/4 mt-3" />
            </div>
          ))}
        </div>
        <div className="hidden lg:block rounded-2xl bg-white border border-slate-200 overflow-hidden">
          <div className="p-5 space-y-3">
            <Bone className="h-5 w-32" />
            <Bone className="h-5 w-2/3" />
            <Bone className="h-3.5 w-1/2" />
          </div>
          <div className="h-80 bg-slate-100" />
        </div>
      </div>
    </div>
  );
}

export function ReviewListSkeleton() {
  return (
    <div role="status" aria-label="Loading submissions" className={`space-y-3 ${PULSE}`}>
      {Array.from({ length: 2 }, (_, i) => (
        <div key={i} className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Bone className="h-5 w-12" />
            <Bone className="h-5 w-28" />
          </div>
          <Bone className="h-5 w-3/5" />
          <Bone className="h-3 w-5/6" />
          <Bone className="h-2 w-full" />
          <div className="flex gap-2">
            <Bone className="h-8 flex-1" />
            <Bone className="h-8 flex-1" />
          </div>
        </div>
      ))}
    </div>
  );
}
