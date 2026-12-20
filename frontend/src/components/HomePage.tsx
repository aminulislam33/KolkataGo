import { ArrowRight } from 'lucide-react';
import type { AppPage, SiteStats } from '../types/transit';
import { SITE_CONFIG } from '../config/site';

interface HomePageProps {
  stats: SiteStats | null;
  onNavigate: (page: AppPage) => void;
}

export function HomePage({ stats, onNavigate }: HomePageProps) {
  return (
    <div className="min-h-[calc(100vh-4rem)] flex flex-col bg-[#F6F9FC]">
      {/* Centered Hero Section with full Kolkata skyline illustration */}
      <section className="relative overflow-hidden bg-[#F7F9FC] border-b border-slate-200/70 min-h-[calc(100dvh-4rem)] sm:min-h-0 flex flex-col justify-start">
        {/* Background illustration anchored cleanly at bottom (portrait on mobile, landscape on desktop) */}
        <picture className="pointer-events-none select-none">
          <source media="(max-width: 639px)" srcSet="/hero-bg-mobile.jpg" />
          <img
            src="/hero-bg.jpg"
            alt="Illustrated Kolkata skyline featuring Howrah Station, Howrah Bridge, Metro, tram, taxi, WBTC bus, and Victoria Memorial"
            className="pointer-events-none select-none absolute inset-x-0 bottom-0 w-full h-full object-cover object-bottom brightness-[1.02] saturate-[1.06] contrast-[0.98]"
          />
        </picture>
        {/* Soft sky gradient matching the artwork sky so text pops crisply */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#F7F9FC]/96 sm:from-[#F7F9FC] via-[#F7F9FC]/72 via-[42%] sm:via-[52%] to-transparent" />
        {/* Very subtle left/right edge vignette for large screens */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 sm:h-16 bg-gradient-to-t from-[#F6F9FC]/35 sm:from-[#F6F9FC]/45 to-transparent" />

        <div className="relative max-w-4xl mx-auto px-5 sm:px-6 pt-8 sm:pt-14 pb-[46vw] min-[480px]:pb-64 sm:pb-60 lg:pb-72 text-center">
          {/* Logo centerpiece */}
          <div className="mx-auto w-20 h-20 sm:w-28 sm:h-28 rounded-2xl sm:rounded-3xl bg-white/95 backdrop-blur-sm shadow-float border border-slate-200/80 p-1.5 sm:p-2 flex items-center justify-center mb-4 sm:mb-5">
            <img
              src="/logo.png"
              alt={`${SITE_CONFIG.appName} logo`}
              className="w-full h-full object-contain"
            />
          </div>

          <div className="text-[11px] sm:text-xs font-bold uppercase tracking-[0.16em] sm:tracking-[0.18em] text-[#004B8D] mb-3 sm:mb-4">
            Kolkata Multi-Modal Transit Planner
          </div>

          <h1 className="text-[2.05rem] sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-[#0B2D4D] leading-[1.08] drop-shadow-[0_1px_12px_rgba(255,255,255,0.9)]">
            Navigate Kolkata{' '}
            <span className="bg-gradient-to-r from-[#004B8D] via-[#009B5D] to-[#D99B00] bg-clip-text text-transparent">
              in one smart route
            </span>
          </h1>

          <p className="mt-3.5 sm:mt-4 max-w-2xl mx-auto text-[14.5px] sm:text-lg text-slate-700 leading-relaxed drop-shadow-[0_1px_8px_rgba(255,255,255,0.95)]">
            Combine <strong className="font-semibold text-[#004B8D]">Metro</strong>,{' '}
            <strong className="font-semibold text-[#004B8D]">Suburban Rail</strong>,{' '}
            <strong className="font-semibold text-[#B45309]">Buses</strong>,{' '}
            <strong className="font-semibold text-rose-700">Minibuses</strong>, and{' '}
            <strong className="font-semibold text-[#009B5D]">Autos</strong> into a single door-to-door
            itinerary — with honest time, fare, and traffic trade-offs.
          </p>

          {/* BIG centered primary CTA button */}
          <div className="mt-6 sm:mt-8 flex flex-col items-center justify-center gap-3">
            <button
              onClick={() => onNavigate('planner')}
              className="group w-full max-w-xs sm:w-auto inline-flex items-center justify-center gap-3 rounded-2xl bg-[#004B8D] hover:bg-[#003a6e] active:scale-[0.99] text-white px-8 py-4 sm:px-10 sm:py-5 text-base sm:text-xl font-extrabold tracking-tight shadow-[0_14px_34px_rgba(0,75,141,0.36)] hover:shadow-[0_18px_42px_rgba(0,75,141,0.44)] ring-4 ring-white/80 transition-all"
            >
              Try This App
              <ArrowRight className="w-5 h-5 sm:w-6 sm:h-6 group-hover:translate-x-1 transition-transform" />
            </button>

            <div className="flex flex-wrap items-center justify-center gap-x-3 sm:gap-x-4 gap-y-1.5 rounded-full bg-white/90 backdrop-blur-sm border border-slate-200/80 px-4 py-1.5 text-xs sm:text-sm font-medium text-slate-600 shadow-sm">
              <button
                onClick={() => onNavigate('data')}
                className="hover:text-[#004B8D] transition"
              >
                How our data is verified
              </button>
              <span className="text-slate-300">•</span>
              <button
                onClick={() => onNavigate('about')}
                className="hover:text-[#004B8D] transition"
              >
                Learn how it works
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Live Network & Visitor Stats Strip */}
      <section className="relative z-10 max-w-5xl w-full mx-auto px-4 sm:px-6 pt-5 sm:pt-0 sm:-mt-8 pb-10 sm:pb-12">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          <StatCard
            value={stats ? stats.nodesCount.toLocaleString() : '463'}
            label="Transit Hubs & Stops"
            accent="border-t-[#004B8D]"
          />
          <StatCard
            value={stats ? stats.edgesCount.toLocaleString() : '6,352'}
            label="Directed Route Links"
            accent="border-t-[#009B5D]"
          />
          <StatCard
            value={stats ? `${stats.routesCount}+` : '257+'}
            label="Active Transit Routes"
            accent="border-t-[#F5B700]"
          />
          <StatCard
            value={stats ? stats.visitorCount.toLocaleString() : '—'}
            label="Total Visitors"
            accent="border-t-rose-500"
          />
        </div>
      </section>

      {/* Core Capabilities */}
      <section className="max-w-6xl w-full mx-auto px-4 sm:px-6 pb-16">
        <div className="grid md:grid-cols-3 gap-5">
          <FeatureCard
            index="01"
            accent="text-[#004B8D] border-t-[#004B8D]"
            title="True Multi-Modal Routing"
            description="Automatically snaps your GPS or pinned spot to nearby stops across Metro, Suburban Rail, Bus, Minibus, and Auto, linking transfers smoothly."
          />
          <FeatureCard
            index="02"
            accent="text-[#009B5D] border-t-[#009B5D]"
            title="Side-by-Side Trade-Offs"
            description="Compare the fastest, cheapest, shortest, and most comfortable AC routes together so you pick based on budget, luggage, or urgency."
          />
          <FeatureCard
            index="03"
            accent="text-[#B45309] border-t-[#F5B700]"
            title="Live Traffic & Crowdsourcing"
            description="Commuters can report congestion, waterlogging, roadblocks, or suspended buses in real time to immediately warn and reroute others."
          />
        </div>
      </section>

      {/* Clean Footer */}
      <footer className="mt-auto border-t border-slate-200/80 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <img
              src="/logo.png"
              alt={SITE_CONFIG.appName}
              className="w-6 h-6 object-contain mix-blend-multiply"
            />
            <span className="font-semibold text-[#004B8D]">{SITE_CONFIG.appName}</span>
            <span>· {SITE_CONFIG.developer.name} · {SITE_CONFIG.developer.affiliation}</span>
          </div>
          <div className="flex items-center gap-4">
            <button onClick={() => onNavigate('about')} className="hover:text-[#004B8D]">
              About
            </button>
            <button onClick={() => onNavigate('data')} className="hover:text-[#004B8D]">
              Data & Credibility
            </button>
            <button onClick={() => onNavigate('contact')} className="hover:text-[#004B8D]">
              Contact Developer
            </button>
            {stats && (
              <span className="inline-flex items-center rounded-full bg-[#F6F9FC] border border-slate-200 px-2.5 py-1 font-semibold text-slate-700">
                {stats.visitorCount.toLocaleString()} visits
              </span>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}

function StatCard({
  value,
  label,
  accent,
}: {
  value: string;
  label: string;
  accent: string;
}) {
  return (
    <div
      className={`rounded-2xl bg-white/95 backdrop-blur-sm border border-slate-200/90 border-t-4 ${accent} shadow-float px-4 py-5 sm:p-5 text-center`}
    >
      <div className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0B2D4D]">
        {value}
      </div>
      <div className="text-[11px] sm:text-xs font-medium text-slate-500 mt-1">{label}</div>
    </div>
  );
}

function FeatureCard({
  index,
  accent,
  title,
  description,
}: {
  index: string;
  accent: string;
  title: string;
  description: string;
}) {
  return (
    <div className={`rounded-2xl bg-white border border-slate-200/90 border-t-4 ${accent} shadow-card p-6 space-y-2.5`}>
      <span className="block text-xs font-extrabold tracking-widest uppercase">
        {index}
      </span>
      <h3 className="text-base font-bold text-[#0B2D4D]">{title}</h3>
      <p className="text-sm text-slate-600 leading-relaxed">{description}</p>
    </div>
  );
}
