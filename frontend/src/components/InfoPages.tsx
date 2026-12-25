import {
  ArrowRight,
  ExternalLink,
  Github,
  Linkedin,
  Mail,
  MapPin,
  User,
} from 'lucide-react';
import type { AppPage, SiteStats } from '../types/transit';
import { SITE_CONFIG } from '../config/site';

interface PageProps {
  stats: SiteStats | null;
  onNavigate: (page: AppPage) => void;
}

export function AboutPage({ stats, onNavigate }: PageProps) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-center gap-5">
        <img
          src="/logo.webp"
          alt={SITE_CONFIG.appName}
          className="w-20 h-20 object-contain rounded-2xl bg-white p-2 border border-slate-200 shadow-sm shrink-0"
        />
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-[#004B8D]">
            About Kolkata Go
          </span>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 mt-1">
            Built for how Kolkata actually moves
          </h1>
          <p className="text-sm sm:text-base text-slate-600 mt-2 leading-relaxed">
            Kolkata has one of India’s most vibrant — and most wonderfully chaotic — public transit
            networks. A real trip might mean an auto to the Metro, a quick walk across a crossing,
            and a private bus across the river. <strong>{SITE_CONFIG.appName}</strong> brings every
            Metro line, suburban train, bus, minibus, and shared auto together into one honest,
            easy-to-read companion.
          </p>
        </div>
      </div>

      {/* Architecture cards */}
      <div className="grid sm:grid-cols-2 gap-4">
        <InfoCard
          index="01"
          accent="border-t-[#004B8D] text-[#004B8D]"
          title="Every Turn & One-Way Loop Modeled"
          body="Unlike basic point-to-point apps, every bus, minibus, metro, rail, auto, and walking link is modeled directionally — capturing real Kolkata loops where the return trip takes a completely different road (like Mini Bus RT-6 or C-23A)."
        />
        <InfoCard
          index="02"
          accent="border-t-[#009B5D] text-[#009B5D]"
          title="Smart Search From Any Street or Shop"
          body="You don’t need to know the nearest stop name. Start from live GPS or type any shop, road, or landmark — we find the closest viable stops across all modes automatically."
        />
        <InfoCard
          index="03"
          accent="border-t-[#F5B700] text-[#B45309]"
          title="Fast Rust Engine, Clean Map"
          body="Powered by an in-memory Rust routing engine running multi-criteria pathfinding in milliseconds, paired with crisp street-matched OSRM routes and curved OpenStreetMap Metro tracks."
        />
        <InfoCard
          index="04"
          accent="border-t-rose-500 text-rose-600"
          title="Grows With Every Commuter"
          body="Daily riders keep the map alive — reporting delays with GPS and live Open-Meteo rain checks, and adding missing bus and auto routes that commuters review and a moderator approves."
        />
      </div>

      {/* Quick stats summary */}
      {stats && (
        <div className="rounded-2xl bg-[#004B8D] text-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-float">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-blue-200">
              Live Graph Snapshot
            </div>
            <div className="text-lg sm:text-xl font-bold mt-1">
              {stats.nodesCount.toLocaleString()} hubs · {stats.edgesCount.toLocaleString()} directed
              edges · {stats.routesCount} active routes
            </div>
            <div className="text-xs text-blue-100 mt-1">
              {stats.metroRoutesCount} Metro lines · {stats.railRoutesCount} Suburban Rail corridors ·{' '}
              {stats.busRoutesCount} Bus & Minibus routes · {stats.autoRoutesCount} Auto corridors
            </div>
          </div>
          <button
            onClick={() => onNavigate('planner')}
            className="shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-white text-[#004B8D] hover:bg-blue-50 px-5 py-3 text-sm font-extrabold transition"
          >
            Open Planner
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Community highlight */}
      <div className="rounded-2xl bg-emerald-50/80 border border-emerald-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-bold uppercase tracking-wider text-[#009B5D]">
            Community-Built Together
          </div>
          <h2 className="text-lg font-extrabold text-[#0B2D4D]">
            Your local knowledge belongs on the map
          </h2>
          <p className="text-xs sm:text-sm text-emerald-900/80 leading-relaxed">
            Submit even partial info about a missing bus or auto stand. We check OpenStreetMap &amp;
            Wikipedia to fill the gaps and let you review the preview first. It goes live after
            commuters review it and a moderator approves.
          </p>
        </div>
        <button
          onClick={() => onNavigate('contribute')}
          className="shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-[#009B5D] hover:bg-[#007f4c] text-white px-5 py-3 text-sm font-bold transition"
        >
          Contribute Now
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Known roadmap */}
      <div className="rounded-2xl bg-white border border-slate-200 p-6 space-y-3 shadow-card">
        <h2 className="text-lg font-bold text-slate-900">What’s coming next</h2>
        <ul className="space-y-2 text-sm text-slate-600 list-disc pl-5">
          <li>Expanding zone-by-zone into East, North, and South Kolkata originating bus hubs (Howrah &amp; all 8 Central Kolkata hubs are already live).</li>
          <li>Exact official distance-based Metro and WBTC stage fare-slab enforcement.</li>
          <li>Saved favorite daily commutes and quick Bengali language toggle.</li>
          <li>Even richer peer-verified auto stand networks and local suburban rail feeders.</li>
        </ul>
      </div>
    </div>
  );
}

export function DataCredibilityPage({ stats, onNavigate }: PageProps) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div>
        <span className="text-xs font-bold uppercase tracking-wider text-[#009B5D]">
          Data sources
        </span>
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 mt-1">
          Where our data comes from
        </h1>
        <p className="text-sm sm:text-base text-slate-600 mt-2 leading-relaxed">
          Kolkata does not currently publish a single unified official GTFS feed covering private
          buses, minibuses, autos, metro, and suburban rail. So we put one together from open map
          data, web searches done with AI tools, a train timetable website, and corrections from
          commuters. It is not official
          data, and some of it will be wrong.
        </p>
      </div>

      {/* Source Breakdown */}
      <div className="grid sm:grid-cols-2 gap-4">
        <SourceCard
          badge="Open map data"
          badgeClass="bg-emerald-50 text-emerald-700 border-emerald-200"
          title="OpenStreetMap & OSRM Streets"
          points={[
            'Station coordinates for Kolkata Metro (51 snapped) and Suburban Rail (14 snapped).',
            'Real curved track geometry for all 5 operational Metro lines (Blue, Green, Orange, Purple, Yellow).',
            'Every bus, minibus, and auto branch is snapped to real Kolkata & Howrah street polylines (765+ unique road pairs).',
          ]}
        />
        <SourceCard
          badge="AI-assisted"
          badgeClass="bg-amber-50 text-amber-800 border-amber-200"
          title="Bus & Auto Routes"
          points={[
            'Bus stops: we asked Google’s AI Mode to list them, one zone at a time.',
            'Bus routes: we gave each route to Google Gemini, which searched the web for its stops.',
            'Shared auto routes: also found by Gemini.',
            'AI tools make mistakes. A stop may be missing, misplaced or out of date, so please correct what you know.',
          ]}
        />
        <SourceCard
          badge="Community"
          badgeClass="bg-blue-50 text-blue-700 border-blue-200"
          title="Peer-Reviewed Route Additions"
          points={[
            'Any commuter can submit a missing bus or auto route, stop, auto stand, or route correction.',
            'Missing zones, coordinates, and intermediate stops are enriched from OpenStreetMap & Wikipedia for user confirmation first.',
            'Commuters review each submission (no self-approvals), and a moderator approves it before it goes live.',
          ]}
        />
        <SourceCard
          badge="Live reports"
          badgeClass="bg-rose-50 text-rose-700 border-rose-200"
          title="Smart Disruption Checks"
          points={[
            'Report by typing a shop/landmark out the window, tapping GPS, or picking a map pin.',
            'One vote per network connection, rate limiting, and automatic 300 m duplicate merging stop spam.',
            'On-scene GPS bonus (≤ 500 m) and live Open-Meteo rainfall verification boost trustworthy waterlogging alerts.',
          ]}
        />
        <div className="sm:col-span-2">
          <SourceCard
            badge="Stored timetable"
            badgeClass="bg-slate-50 text-slate-700 border-slate-200"
            title="Suburban Trains"
            points={[
              'EMU and MEMU train timings in the Eastern and South Eastern Railway zones come from India Rail Info (indiarailinfo.com), an independent website.',
              'This is a saved copy, not a live feed. Check important trains with Indian Railways.',
            ]}
          />
        </div>
      </div>

      {/* Zone Progress */}
      <div className="rounded-2xl bg-white border border-slate-200 p-6 shadow-card space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-slate-900">Coverage Rollout Status</h2>
          {stats && (
            <span className="text-xs font-semibold text-slate-500">
              App v{stats.appVersion ?? SITE_CONFIG.appVersion} · Data v{stats.version}
            </span>
          )}
        </div>
        <div className="space-y-3.5">
          {SITE_CONFIG.zoneProgress.map((item) => (
            <div key={item.zone} className="space-y-1">
              <div className="flex items-center justify-between text-xs sm:text-sm">
                <span className="font-semibold text-slate-800">{item.zone}</span>
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                    item.pct === 100
                      ? 'bg-emerald-50 text-emerald-700'
                      : item.pct >= 30
                      ? 'bg-amber-50 text-amber-700'
                      : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {item.status}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    item.pct === 100
                      ? 'bg-[#009B5D]'
                      : item.pct >= 30
                      ? 'bg-[#F5B700]'
                      : 'bg-slate-300'
                  }`}
                  style={{ width: `${item.pct}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500">{item.note}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Honest Limitations Banner */}
      <div className="rounded-2xl bg-amber-50/90 border border-amber-200 border-l-4 border-l-amber-500 p-5">
        <div className="space-y-1.5 text-sm text-amber-900">
          <h3 className="font-bold">Important Accuracy Disclaimer</h3>
          <p className="text-xs sm:text-sm leading-relaxed text-amber-800">
            Because Kolkata private buses and shared autos lack official live GPS/GTFS telemetry,
            travel times and fares are <strong>modeled estimates</strong> based on route distance,
            typical speeds, and active conditions — not live vehicle tracking. Always verify time-critical
            journeys at the stop. Map tiles are provided by OpenStreetMap contributors (or CARTO
            when configured).
          </p>
        </div>
      </div>

      <div className="flex flex-wrap justify-center gap-3 pt-2">
        <button
          onClick={() => onNavigate('contribute')}
          className="inline-flex items-center gap-2 rounded-2xl bg-[#009B5D] hover:bg-[#007f4c] text-white px-7 py-3.5 text-sm font-bold shadow-card transition"
        >
          Add or Correct a Route
          <ArrowRight className="w-4 h-4" />
        </button>
        <button
          onClick={() => onNavigate('planner')}
          className="inline-flex items-center gap-2 rounded-2xl bg-[#004B8D] hover:bg-[#003a6e] text-white px-7 py-3.5 text-sm font-bold shadow-card transition"
        >
          Open Transit Planner
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export function ContactPage({ stats, onNavigate }: PageProps) {
  const dev = SITE_CONFIG.developer;

  return (
    <div className="relative min-h-[calc(100dvh-4rem)] overflow-hidden bg-[#F7F9FC]">
      {/* Subtle line-art background featuring Howrah Bridge & Victoria Memorial */}
      <img
        src="/contact-bg.webp"
        alt=""
        aria-hidden="true"
        className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover object-[76%_bottom] sm:object-right-bottom opacity-80 sm:opacity-85"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b sm:bg-gradient-to-r from-[#F7F9FC]/90 sm:from-[#F7F9FC]/85 via-[#F7F9FC]/55 sm:via-[#F7F9FC]/35 to-transparent" />

      <div className="relative max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12 pb-20 sm:pb-12 space-y-6 sm:space-y-8">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-[#004B8D]">
            Developer & Feedback
          </span>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 mt-1">
            Contact the Developer
          </h1>
          <p className="text-sm sm:text-base text-slate-600 mt-2">
            Spotted a wrong stop, missing Kolkata minibus/auto route, or want to collaborate? Reach
            out directly.
          </p>
        </div>

        <div className="rounded-3xl bg-white/90 backdrop-blur-sm border border-slate-200/90 shadow-float overflow-hidden">
          <div className="h-24 bg-gradient-to-r from-[#004B8D] via-[#009B5D] to-[#F5B700]" />
          <div className="px-6 sm:px-8 pb-8">
            <div className="-mt-11 mb-4 flex items-end justify-between gap-4">
              <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-white border-4 border-white shadow-card overflow-hidden shrink-0">
                {dev.photo ? (
                  <img
                    src={dev.photo}
                    alt={dev.name}
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <div className="w-full h-full bg-slate-100 flex items-center justify-center text-[#004B8D]">
                    <User className="w-10 h-10" />
                  </div>
                )}
              </div>
              {stats && (
                <div className="inline-flex items-center rounded-full bg-slate-50 border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 mb-1">
                  {stats.visitorCount.toLocaleString()} site visitors
                </div>
              )}
            </div>

            <h2 className="text-2xl font-extrabold text-slate-900">{dev.name}</h2>
            <p className="text-sm font-semibold text-[#004B8D]">{dev.role}</p>
            <p className="text-xs text-slate-500 mt-0.5">{dev.affiliation}</p>
            <p className="text-sm text-slate-600 mt-4 leading-relaxed">{dev.bio}</p>

            <div className="mt-6 grid sm:grid-cols-2 gap-3">
              <a
                href={`mailto:${dev.email}`}
                className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/90 hover:bg-blue-50 hover:border-blue-200 px-4 py-3 text-sm transition"
              >
                <Mail className="w-4 h-4 text-[#004B8D] shrink-0" />
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Email
                  </div>
                  <div className="font-semibold text-slate-800 break-words">{dev.email}</div>
                </div>
              </a>

              <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/90 px-4 py-3 text-sm">
                <MapPin className="w-4 h-4 text-[#009B5D] shrink-0" />
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Location
                  </div>
                  <div className="font-semibold text-slate-800">{dev.location}</div>
                </div>
              </div>

              <a
                href={dev.github}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 hover:bg-slate-50 px-4 py-3 text-sm transition"
              >
                <span className="flex items-center gap-2.5 font-semibold text-slate-800">
                  <Github className="w-4 h-4" />
                  GitHub
                </span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </a>

              <a
                href={dev.linkedin}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/95 hover:bg-slate-50 px-4 py-3 text-sm transition"
              >
                <span className="flex items-center gap-2.5 font-semibold text-slate-800">
                  <Linkedin className="w-4 h-4 text-[#0A66C2]" />
                  LinkedIn
                </span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </a>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap justify-center gap-x-8 gap-y-3">
          <button
            onClick={() => onNavigate('support')}
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#004B8D] hover:underline"
          >
            Buy me a coffee
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            onClick={() => onNavigate('planner')}
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#004B8D] hover:underline"
          >
            Back to Transit Planner
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

function InfoCard({
  index,
  accent,
  title,
  body,
}: {
  index: string;
  accent: string;
  title: string;
  body: string;
}) {
  return (
    <div className={`rounded-2xl bg-white border border-slate-200 border-t-4 ${accent} p-5 shadow-card space-y-2`}>
      <span className="block text-[11px] font-extrabold tracking-widest uppercase">
        {index}
      </span>
      <h3 className="text-sm font-bold text-slate-900">{title}</h3>
      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{body}</p>
    </div>
  );
}

function SourceCard({
  badge,
  badgeClass,
  title,
  points,
}: {
  badge: string;
  badgeClass: string;
  title: string;
  points: string[];
}) {
  return (
    <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-card space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900">{title}</h3>
        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeClass}`}>
          {badge}
        </span>
      </div>
      <ul className="space-y-1.5 text-xs text-slate-600 list-disc pl-4 leading-relaxed">
        {points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
    </div>
  );
}
