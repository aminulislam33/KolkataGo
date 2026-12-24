import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ExternalLink, Loader2, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import type {
  ConditionsResponse,
  ContributionRecord,
  NetworkResponse,
  SearchMissRecord,
  TrafficScenario,
} from '../types/transit';
import { api, ApiError } from '../lib/api';
import { MODE_META, safeWebUrl, timeAgo } from '../lib/format';
import { buildRouteCatalog, type CatalogRoute } from '../lib/routeCatalog';
import { KIND_LABELS } from './ContributePage';
import DraftPreviewMap from './DraftPreviewMap';

type Decision = 'approve' | 'reject';

// Session storage, so the token is forgotten when the tab closes.
const TOKEN_KEY = 'kolkata_go_admin_token';

function readToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
}

function storeToken(token: string) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage may be blocked; the token then lasts until the page reloads.
  }
}

export default function AdminPage({ network }: { network: NetworkResponse | null }) {
  const [token, setToken] = useState(readToken);
  const [notice, setNotice] = useState<string | null>(null);

  const signOut = useCallback((reason: string | null = null) => {
    storeToken('');
    setToken('');
    setNotice(reason);
  }, []);

  return (
    <div className="min-h-[calc(100dvh-4rem)] bg-[#F6F9FC]">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        {token ? (
          <AdminTools token={token} network={network} onSignOut={signOut} />
        ) : (
          <TokenForm
            notice={notice}
            onAccepted={(accepted) => {
              storeToken(accepted);
              setNotice(null);
              setToken(accepted);
            }}
          />
        )}
      </div>
    </div>
  );
}

function TokenForm({
  notice,
  onAccepted,
}: {
  notice: string | null;
  onAccepted: (token: string) => void;
}) {
  const [value, setValue] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const token = value.trim();
    if (!token) return;
    setChecking(true);
    setError(null);
    try {
      await api.checkAdminToken(token);
      onAccepted(token);
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      setError(
        status === 401
          ? 'That token is not correct.'
          : status === 503
          ? 'ADMIN_TOKEN is not set on the server, or is shorter than 16 characters.'
          : 'Could not check the token. Please try again.'
      );
      setChecking(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="max-w-md mx-auto rounded-2xl bg-white border border-slate-200 shadow-card p-6 space-y-4"
    >
      <div className="space-y-1.5">
        <ShieldCheck className="w-7 h-7 text-[#004B8D]" />
        <h1 className="text-xl font-extrabold text-[#0B2D4D]">Admin sign in</h1>
        <p className="text-sm text-slate-600">
          Enter the <code>ADMIN_TOKEN</code> set on the server. It is forgotten when you close this tab.
        </p>
      </div>
      <input
        type="password"
        autoComplete="current-password"
        aria-label="Admin token"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="w-full rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[15px] sm:text-sm focus:bg-white focus:outline-none focus:border-[#004B8D]"
      />
      {(error || notice) && (
        <p role="alert" className="text-xs font-medium text-rose-700">
          {error ?? notice}
        </p>
      )}
      <button
        type="submit"
        disabled={checking || !value.trim()}
        className="w-full rounded-xl bg-[#004B8D] hover:bg-[#003a6e] disabled:opacity-60 text-white py-2.5 text-sm font-bold transition"
      >
        {checking ? 'Checking...' : 'Sign in'}
      </button>
    </form>
  );
}

function AdminTools({
  token,
  network,
  onSignOut,
}: {
  token: string;
  network: NetworkResponse | null;
  onSignOut: (reason?: string | null) => void;
}) {
  const [pending, setPending] = useState<ContributionRecord[]>([]);
  const [approved, setApproved] = useState<ContributionRecord[]>([]);
  const [misses, setMisses] = useState<SearchMissRecord[]>([]);
  const [conditions, setConditions] = useState<ConditionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const routesById = useMemo(
    () => new Map(buildRouteCatalog(network).map((r) => [r.routeId, r])),
    [network]
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [waiting, live, cond, missed] = await Promise.all([
        api.listContributions('pending_review'),
        api.listContributions('approved'),
        api.getConditions(),
        api.listSearchMisses(token, 50).catch(() => []),
      ]);
      setPending(waiting);
      setApproved(live);
      setConditions(cond);
      setMisses(missed);
    } catch {
      setMessage({ ok: false, text: 'Could not load the review list. Please refresh.' });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ ok: true, text: await action() });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut('The server no longer accepts this token. Please sign in again.');
        return;
      }
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'Something went wrong.' });
    } finally {
      setBusy(false);
    }
  }

  function decide(item: ContributionRecord, decision: Decision) {
    return run(async () => {
      await api.decideContribution(token, item.id, decision);
      await load();
      if (decision === 'approve') return `“${item.routeName}” is now live.`;
      return item.status === 'approved'
        ? `“${item.routeName}” will be removed when the server next restarts.`
        : `“${item.routeName}” was rejected.`;
    });
  }

  function changeScenario(scenario: TrafficScenario) {
    return run(async () => {
      const updated = await api.setDefaultScenario(token, scenario);
      setConditions(updated);
      return `Everyone now starts with “${updated.scenarioLabel}”.`;
    });
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0B2D4D]">Admin</h1>
          <p className="text-sm text-slate-600 mt-1">
            Approved routes appear in Kolkata Go for everyone right away.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load} disabled={loading} className={SMALL_BUTTON}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button onClick={() => onSignOut()} className={SMALL_BUTTON}>
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </div>

      {message && (
        <div
          role="status"
          className={`rounded-2xl border px-4 py-3 text-sm font-medium ${
            message.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {message.text}
        </div>
      )}

      <section className="space-y-3">
        <h2 className={SECTION_TITLE}>Waiting for review ({pending.length})</h2>
        {pending.map((item) => (
          <PendingCard
            key={item.id}
            item={item}
            current={
              item.kind === 'correct_route' ? routesById.get(item.routeId ?? '') : undefined
            }
            busy={busy}
            onDecide={(decision) => decide(item, decision)}
          />
        ))}
        {pending.length === 0 && (
          <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            {loading ? (
              <Loader2 className="w-4 h-4 mx-auto animate-spin" />
            ) : (
              'Nothing is waiting for review.'
            )}
          </div>
        )}
      </section>

      <section className="rounded-2xl bg-white border border-slate-200 p-5 space-y-2">
        <label htmlFor="default-scenario" className="block text-sm font-bold text-[#0B2D4D]">
          City-wide traffic scenario
        </label>
        <p className="text-xs text-slate-500">
          Used by everyone who has not picked their own scenario.
        </p>
        <select
          id="default-scenario"
          value={conditions?.scenario ?? ''}
          disabled={busy || !conditions}
          onChange={(e) => changeScenario(e.target.value as TrafficScenario)}
          className="w-full sm:w-auto rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-sm font-medium"
        >
          {(conditions?.scenarios ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </section>

      {misses.length > 0 && (
        <section className="space-y-2">
          <h2 className={SECTION_TITLE}>Unmatched &amp; abandoned searches ({misses.length})</h2>
          <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100 overflow-hidden">
            {misses.map((m) => (
              <div
                key={`${m.normalizedQuery}_${m.surface}_${m.reason}`}
                className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900">{m.sampleQuery}</span>
                  <span className="ml-2 text-[11px] text-slate-400">
                    {m.surface} · {m.reason === 'no_results' ? 'no results' : 'no pick'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 text-xs text-slate-500">
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-bold text-slate-700">
                    {m.missCount}×
                  </span>
                  <span>{timeAgo(m.lastSeenAt)}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {approved.length > 0 && (
        <section className="space-y-2">
          <h2 className={SECTION_TITLE}>Approved ({approved.length})</h2>
          {approved.map((item) => (
            <div
              key={item.id}
              className="rounded-xl bg-white border border-slate-200 px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 truncate">{item.routeName}</div>
                <div className="text-xs text-slate-500">
                  {KIND_LABELS[item.kind]} · {item.stops.length} stops
                </div>
              </div>
              <ConfirmButton
                label="Remove"
                confirmLabel="Confirm removal"
                disabled={busy}
                className="shrink-0 bg-white border border-slate-200 hover:border-rose-200 text-slate-700 px-3"
                onConfirm={() => decide(item, 'reject')}
              />
            </div>
          ))}
        </section>
      )}
    </>
  );
}

function PendingCard({
  item,
  current,
  busy,
  onDecide,
}: {
  item: ContributionRecord;
  /** The live route a correction would replace. */
  current?: CatalogRoute;
  busy: boolean;
  onDecide: (decision: Decision) => void;
}) {
  const unplaced = item.stops.filter((s) => s.source === 'unresolved');
  return (
    <article className="rounded-2xl bg-white border border-slate-200 shadow-card p-5 space-y-3">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
          <span
            className="rounded-md px-2 py-0.5 text-[10px] font-extrabold text-white"
            style={{ backgroundColor: MODE_META[item.mode].color }}
          >
            {MODE_META[item.mode].label}
          </span>
          <span className="font-bold text-slate-600">{KIND_LABELS[item.kind]}</span>
          <span>
            {item.zone} · {timeAgo(item.createdAt)}
          </span>
        </div>
        <h3 className="text-base font-extrabold text-[#0B2D4D] break-words">{item.routeName}</h3>
        <p className="text-xs text-slate-500">
          {item.approvals} confirmed · {item.rejections} disputed
          {item.kind !== 'add_stop' && (item.bidirectional ? ' · Both directions' : ' · One way')}
          {item.ac && ' · AC'}
        </p>
      </div>

      {unplaced.length > 0 && (
        <p className="flex gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Location unknown, so shown at the city centre: {unplaced.map((s) => s.name).join(', ')}
          </span>
        </p>
      )}

      <DraftPreviewMap stops={item.stops} mode={item.mode} />

      <StopList title={current ? 'Proposed stops' : 'Stops'} names={item.stops.map((s) => s.name)} />
      {current && (
        <StopList title="Current stops (will be replaced)" names={current.stops.map((s) => s.name)} />
      )}
      {item.notes && <p className="text-xs text-slate-600 break-words">Note: “{item.notes}”</p>}

      {item.sources.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {item.sources.map((src, i) => (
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

      <div className="flex gap-2">
        <ConfirmButton
          label="Approve"
          confirmLabel="Confirm: make it live"
          disabled={busy}
          className="flex-1 bg-[#009B5D] hover:bg-[#007f4c] text-white"
          onConfirm={() => onDecide('approve')}
        />
        <ConfirmButton
          label="Reject"
          confirmLabel="Confirm rejection"
          disabled={busy}
          className="flex-1 bg-white border border-slate-200 hover:border-rose-200 text-slate-700"
          onConfirm={() => onDecide('reject')}
        />
      </div>
    </article>
  );
}

function StopList({ title, names }: { title: string; names: string[] }) {
  return (
    <div className="text-xs leading-relaxed break-words">
      <span className="font-bold text-slate-700">{title}:</span>{' '}
      <span className="text-slate-600">{names.join(' → ')}</span>
    </div>
  );
}

/** Needs a second click, because decisions cannot be undone from this page. */
function ConfirmButton({
  label,
  confirmLabel,
  disabled,
  className,
  onConfirm,
}: {
  label: string;
  confirmLabel: string;
  disabled: boolean;
  className: string;
  onConfirm: () => void;
}) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      disabled={disabled}
      onClick={() => {
        if (armed) onConfirm();
        setArmed(!armed);
      }}
      onBlur={() => setArmed(false)}
      className={`rounded-xl py-2 text-xs font-bold transition disabled:opacity-60 ${className} ${
        armed ? 'ring-2 ring-amber-400' : ''
      }`}
    >
      {armed ? confirmLabel : label}
    </button>
  );
}

const SMALL_BUTTON =
  'inline-flex items-center gap-1.5 rounded-full bg-white border border-slate-200 hover:border-[#004B8D]/40 text-slate-700 px-3.5 py-2 text-xs font-bold transition disabled:opacity-60';
const SECTION_TITLE = 'text-xs font-bold uppercase tracking-wider text-slate-500';
