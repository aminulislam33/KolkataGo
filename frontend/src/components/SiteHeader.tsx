import { useState } from 'react';
import { ArrowRight, Menu, X } from 'lucide-react';
import type { AppPage } from '../types/transit';
import { SITE_CONFIG } from '../config/site';

interface SiteHeaderProps {
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
}

const NAV_ITEMS: { id: AppPage; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'routes', label: 'Bus Routes' },
  { id: 'metro', label: 'Metro' },
  { id: 'contribute', label: 'Contribute' },
  { id: 'about', label: 'About' },
  { id: 'data', label: 'Data' },
  { id: 'contact', label: 'Contact' },
];

/** On wider screens these are in the footer only, as the header has no room for them. */
const MOBILE_NAV_ITEMS: typeof NAV_ITEMS = [
  ...NAV_ITEMS,
  { id: 'features', label: 'Features' },
  { id: 'rules', label: 'Community Rules' },
  { id: 'privacy', label: 'Privacy Policy' },
  { id: 'terms', label: 'Terms of Use' },
];

export function SiteHeader({ activePage, onNavigate }: SiteHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  function go(page: AppPage) {
    setMenuOpen(false);
    onNavigate(page);
  }

  return (
    <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <button
          onClick={() => go('home')}
          className="flex items-center gap-2.5 group shrink-0"
        >
          <img
            src="/logo.png"
            alt={SITE_CONFIG.appName}
            className="w-10 h-10 object-contain rounded-lg mix-blend-multiply group-hover:scale-105 transition-transform"
          />
          <div className="text-left">
            <div className="text-base font-extrabold tracking-tight text-[#004B8D] leading-none">
              {SITE_CONFIG.appName}
            </div>
            <div className="text-[10px] font-medium text-slate-500 mt-0.5 leading-none">
              Kolkata Transit Planner
            </div>
          </div>
        </button>

        {/* Desktop nav */}
        <nav className="hidden md:flex items-center gap-1">
          {NAV_ITEMS.map((item) => {
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                onClick={() => go(item.id)}
                className={`px-3.5 py-2 rounded-xl text-sm font-semibold transition ${
                  active
                    ? 'bg-[#004B8D]/10 text-[#004B8D]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <button
            onClick={() => go('planner')}
            className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-[#004B8D] hover:bg-[#003a6e] text-white px-4 py-2 text-xs font-bold shadow-sm transition"
          >
            Try App
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setMenuOpen((v) => !v)}
            className="md:hidden relative w-9 h-9 rounded-xl text-slate-600 hover:bg-slate-100 transition flex items-center justify-center"
            aria-label="Toggle menu"
            aria-expanded={menuOpen}
          >
            <Menu
              className={`w-5 h-5 absolute transition-all duration-200 ease-out ${
                menuOpen ? 'opacity-0 rotate-90 scale-75' : 'opacity-100 rotate-0 scale-100'
              }`}
            />
            <X
              className={`w-5 h-5 absolute transition-all duration-200 ease-out ${
                menuOpen ? 'opacity-100 rotate-0 scale-100' : 'opacity-0 -rotate-90 scale-75'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Mobile menu with smooth slide + fade collapse */}
      <div
        aria-hidden={!menuOpen}
        className={`md:hidden grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
          menuOpen
            ? 'grid-rows-[1fr] opacity-100'
            : 'grid-rows-[0fr] opacity-0 pointer-events-none'
        }`}
      >
        <div className="overflow-hidden">
          <div
            className={`border-t border-slate-100 bg-white px-4 py-3 space-y-1 shadow-lg max-h-[calc(100dvh-4rem)] overflow-y-auto transition-transform duration-300 ease-out ${
              menuOpen ? 'translate-y-0' : '-translate-y-2'
            }`}
          >
            {MOBILE_NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                onClick={() => go(item.id)}
                tabIndex={menuOpen ? 0 : -1}
                className={`w-full text-left px-3 py-2.5 rounded-xl text-sm font-semibold transition ${
                  activePage === item.id
                    ? 'bg-[#004B8D]/10 text-[#004B8D]'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              onClick={() => go('planner')}
              tabIndex={menuOpen ? 0 : -1}
              className="w-full mt-2 inline-flex items-center justify-center gap-2 rounded-xl bg-[#004B8D] text-white py-2.5 text-sm font-bold"
            >
              Try This App
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
