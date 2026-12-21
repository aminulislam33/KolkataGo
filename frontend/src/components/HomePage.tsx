import { ArrowRight, Download } from 'lucide-react';
import type { AppPage, SiteStats } from '../types/transit';
import { SITE_CONFIG } from '../config/site';
import { usePwaInstall } from '../hooks/usePwaInstall';

interface HomePageProps {
  stats: SiteStats | null;
  onNavigate: (page: AppPage) => void;
}

export function HomePage({ stats, onNavigate }: HomePageProps) {
  const { canInstall, triggerInstall } = usePwaInstall();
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
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#F7F9FC]/95 sm:from-[#F7F9FC] via-[#F7F9FC]/70 via-[42%] sm:via-[52%] to-transparent" />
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
            Built for &amp; by Kolkata Commuters
          </div>

          <h1 className="text-[2.05rem] sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-[#0B2D4D] leading-[1.08] drop-shadow-[0_1px_12px_rgba(255,255,255,0.9)]">
            Navigate Kolkata{' '}
            <span className="bg-gradient-to-r from-[#004B8D] via-[#009B5D] to-[#D99B00] bg-clip-text text-transparent">
              in one smart route
            </span>
          </h1>

          <p className="mt-3.5 sm:mt-4 max-w-2xl mx-auto text-[14.5px] sm:text-lg text-slate-700 leading-relaxed drop-shadow-[0_1px_8px_rgba(255,255,255,0.95)]">
            One fast map uniting <strong className="font-semibold text-[#004B8D]">Metro</strong>,{' '}
            <strong className="font-semibold text-[#004B8D]">Suburban Rail</strong>,{' '}
            <strong className="font-semibold text-[#B45309]">Buses</strong>,{' '}
            <strong className="font-semibold text-rose-700">Minibuses</strong>, and{' '}
            <strong className="font-semibold text-[#009B5D]">Shared Autos</strong>. Search any street
            or shop, compare real time vs. fare trade-offs, and help keep Kolkata moving together.
          </p>

          {/* BIG centered primary CTA button */}
          <div className="mt-6 sm:mt-8 flex flex-col items-center justify-center gap-3">
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 w-full">
              <button
                onClick={() => onNavigate('planner')}
                className="group w-full max-w-xs sm:w-auto inline-flex items-center justify-center gap-3 rounded-2xl bg-[#004B8D] hover:bg-[#003a6e] active:scale-[0.99] text-white px-8 py-4 sm:px-10 sm:py-5 text-base sm:text-xl font-extrabold tracking-tight shadow-[0_14px_34px_rgba(0,75,141,0.36)] hover:shadow-[0_18px_42px_rgba(0,75,141,0.44)] ring-4 ring-white/80 transition-all"
              >
                Try This App
                <ArrowRight className="w-5 h-5 sm:w-6 sm:h-6 group-hover:translate-x-1 transition-transform" />
              </button>

              {canInstall && (
                <button
                  onClick={triggerInstall}
                  className="w-full max-w-xs sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl bg-white hover:bg-emerald-50 border-2 border-[#009B5D] text-[#009B5D] px-6 py-3.5 sm:py-4 text-sm sm:text-base font-extrabold shadow-card transition-all"
                >
                  <Download className="w-4 h-4 sm:w-5 sm:h-5" />
                  Install App
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-3 sm:gap-x-4 gap-y-1.5 rounded-full bg-white/90 backdrop-blur-sm border border-slate-200/80 px-4 py-1.5 text-xs sm:text-sm font-medium text-slate-600 shadow-sm">
              <button
                onClick={() => onNavigate('routes')}
                className="hover:text-[#004B8D] transition"
              >
                Bus Routes
              </button>
              <span className="text-slate-300">•</span>
              <button
                onClick={() => onNavigate('metro')}
                className="hover:text-[#009B5D] transition"
              >
                Metro Lines
              </button>
              <span className="text-slate-300">•</span>
              <button
                onClick={() => onNavigate('contribute')}
                className="font-semibold text-[#009B5D] hover:text-[#007f4c] transition"
              >
                Add a Missing Route
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Live Network & Visitor Stats Strip */}
      <section className="relative z-10 max-w-5xl w-full mx-auto px-4 sm:px-6 pt-5 sm:pt-0 sm:-mt-8 pb-10 sm:pb-12">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          <StatCard
            value={stats ? stats.nodesCount.toLocaleString() : '597'}
            label="Transit Hubs & Stops"
            accent="border-t-[#004B8D]"
          />
          <StatCard
            value={stats ? stats.edgesCount.toLocaleString() : '9,613'}
            label="Directed Route Links"
            accent="border-t-[#009B5D]"
          />
          <StatCard
            value={stats ? `${stats.routesCount}+` : '363+'}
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
      <section className="max-w-6xl w-full mx-auto px-4 sm:px-6 pb-12 space-y-6">
        <div className="text-center max-w-2xl mx-auto">
          <div className="text-xs font-bold uppercase tracking-[0.16em] text-[#004B8D]">
            Why Commuters Love Kolkata Go
          </div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0B2D4D] mt-1.5">
            Stop guessing which bus to take or where to switch
          </h2>
          <p className="text-sm sm:text-base text-slate-600 mt-2">
            From daily office runs to monsoon evenings and first-time visits — everything you need
            to cross Kolkata with confidence.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 gap-6">
          <FeatureCard
            index="01"
            image="/feature-multimodal.jpg"
            imageAlt="Kolkata train, Metro, bus, taxi, auto-rickshaw, and hand-pulled rickshaw connecting on one smartphone transit map"
            badgeClass="bg-[#004B8D] text-white"
            accentClass="text-[#004B8D] group-hover:text-[#003a6e]"
            borderAccent="border-t-[#004B8D]"
            title="Every Mode, One Seamless Trip"
            description="Type any shop, street, landmark, or use live GPS. We match nearby stops across Metro, Suburban Rail, Bus, Minibus, and Auto — then compare fastest, cheapest, shortest, and AC options side by side."
            cta="Open Trip Planner"
            onClick={() => onNavigate('planner')}
          />
          <FeatureCard
            index="02"
            image="/feature-directory.jpg"
            imageAlt="Search bus routes and explore all 5 operational Kolkata Metro lines with stop lists and interchanges"
            badgeClass="bg-[#009B5D] text-white"
            accentClass="text-[#009B5D] group-hover:text-[#007f4c]"
            borderAccent="border-t-[#009B5D]"
            title="Instant Bus & Metro Directory"
            description="Look up any bus route by number, name, or source-to-destination stop pair with street-matched maps and full stop lists — plus explore all 5 operational Kolkata Metro lines and interchanges."
            cta="Browse Routes & Metro"
            onClick={() => onNavigate('routes')}
          />
          <FeatureCard
            index="03"
            image="/feature-conditions.jpg"
            imageAlt="Live Kolkata conditions showing Open-Meteo rainfall tracking, waterlogging, traffic jams, roadblocks, and verified commuter reports"
            badgeClass="bg-[#D97706] text-white"
            accentClass="text-[#B45309] group-hover:text-[#92400E]"
            borderAccent="border-t-[#F5B700]"
            title="Verified Real-World Conditions"
            description="Report waterlogging, jams, or roadblocks by typing the shop outside your window, using GPS, or dropping a pin. Reports merge duplicates, check live Kolkata rainfall via Open-Meteo, and reward on-scene confirmations."
            cta="Check Live Conditions"
            onClick={() => onNavigate('planner')}
          />
          <FeatureCard
            index="04"
            image="/feature-community.jpg"
            imageAlt="Community transit map workflow showing adding missing stops, OpenStreetMap and Wikipedia auto-fill, and 3 peer confirmations"
            badgeClass="bg-rose-600 text-white"
            accentClass="text-rose-600 group-hover:text-rose-700"
            borderAccent="border-t-rose-500"
            title="Community-Powered & Peer-Reviewed"
            description="Missing your neighborhood bus, railway station, or auto stand? Share whatever partial stops you know — we auto-fill missing details from OpenStreetMap & Wikipedia, let you verify first, and push it live once 3 peers confirm."
            cta="Add or Review a Route"
            onClick={() => onNavigate('contribute')}
          />
        </div>
      </section>

      {/* Community Callout Banner */}
      <section className="max-w-6xl w-full mx-auto px-4 sm:px-6 pb-16">
        <div className="rounded-3xl bg-[#0B2D4D] text-white p-7 sm:p-10 shadow-float flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-2xl space-y-2">
            <div className="text-xs font-bold uppercase tracking-[0.16em] text-[#F5B700]">
              Community Driven · Open &amp; Honest
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight">
              Know a Kolkata route we missed? Help the whole city travel smarter.
            </h2>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              Kolkata doesn’t have one official live feed for private buses, minibuses, and autos —
              so daily riders are our superpower. Every new route, corrected stop, and peer review
              makes tomorrow’s commute better for everyone.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0">
            <button
              onClick={() => onNavigate('contribute')}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#009B5D] hover:bg-[#007f4c] text-white px-6 py-3.5 text-sm font-extrabold transition"
            >
              Add or Correct a Route
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              onClick={() => onNavigate('data')}
              className="inline-flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white px-6 py-3 text-xs sm:text-sm font-semibold transition"
            >
              See How Data Is Verified
            </button>
          </div>
        </div>
      </section>

      {/* Clean Footer */}
      <footer className="mt-auto border-t border-slate-200/80 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-2 text-center sm:text-left">
            <img
              src="/logo.png"
              alt={SITE_CONFIG.appName}
              className="w-6 h-6 object-contain mix-blend-multiply shrink-0"
            />
            <span className="font-semibold text-[#004B8D]">{SITE_CONFIG.appName}</span>
            <span className="rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
              v{stats?.appVersion ?? SITE_CONFIG.appVersion}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4">
            <button onClick={() => onNavigate('routes')} className="hover:text-[#004B8D]">
              Bus Routes
            </button>
            <button onClick={() => onNavigate('metro')} className="hover:text-[#004B8D]">
              Metro
            </button>
            <button onClick={() => onNavigate('contribute')} className="hover:text-[#009B5D]">
              Contribute
            </button>
            <button onClick={() => onNavigate('about')} className="hover:text-[#004B8D]">
              About
            </button>
            <button onClick={() => onNavigate('data')} className="hover:text-[#004B8D]">
              Data
            </button>
            <button onClick={() => onNavigate('contact')} className="hover:text-[#004B8D]">
              Contact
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
  image,
  imageAlt,
  badgeClass,
  accentClass,
  borderAccent,
  title,
  description,
  cta,
  onClick,
}: {
  index: string;
  image: string;
  imageAlt: string;
  badgeClass: string;
  accentClass: string;
  borderAccent: string;
  title: string;
  description: string;
  cta: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group text-left flex flex-col overflow-hidden rounded-3xl bg-white border border-slate-200/90 border-t-4 ${borderAccent} shadow-card hover:shadow-float hover:-translate-y-0.5 transition-all duration-200`}
    >
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-slate-100 border-b border-slate-100">
        <img
          src={image}
          alt={imageAlt}
          loading="lazy"
          className="w-full h-full object-cover object-center group-hover:scale-[1.03] transition-transform duration-300"
        />
        <span
          className={`absolute top-3 left-3 rounded-full ${badgeClass} px-2.5 py-1 text-[11px] font-extrabold tracking-widest shadow-sm`}
        >
          {index}
        </span>
      </div>
      <div className="flex-1 flex flex-col p-5 sm:p-6 space-y-2.5">
        <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-[#0B2D4D]">
          {title}
        </h3>
        <p className="text-sm text-slate-600 leading-relaxed flex-1">{description}</p>
        <div
          className={`pt-2 inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold ${accentClass} transition-colors`}
        >
          {cta}
          <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
        </div>
      </div>
    </button>
  );
}
