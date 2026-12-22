import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Menu, X } from 'lucide-react';
import type { AppPage } from '../types/transit';
import { SITE_CONFIG } from '../config/site';

interface SiteHeaderProps {
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
}

type NavItem = { id: AppPage; label: string };

const NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'Home' },
  { id: 'routes', label: 'Bus Routes' },
  { id: 'metro', label: 'Metro' },
  { id: 'contribute', label: 'Contribute' },
  { id: 'features', label: 'Features' },
  { id: 'about', label: 'About' },
  { id: 'contact', label: 'Contact' },
  { id: 'support', label: 'Support Me' },
];

/** In the menu on small screens; wider ones have them in the footer. */
const MORE_ITEMS: NavItem[] = [
  { id: 'data', label: 'Data' },
  { id: 'rules', label: 'Community Rules' },
  { id: 'privacy', label: 'Privacy Policy' },
  { id: 'terms', label: 'Terms of Use' },
];

export function SiteHeader({ activePage, onNavigate }: SiteHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      toggleRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  /** Real links, so they can also be opened in a new tab. */
  function linkTo(page: AppPage) {
    return {
      href: page === 'home' ? '#' : `#${page}`,
      'aria-current': activePage === page ? ('page' as const) : undefined,
      onClick: (e: React.MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        setMenuOpen(false);
        onNavigate(page);
      },
    };
  }

  return (
    <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <a {...linkTo('home')} className="flex items-center gap-2.5 group shrink-0">
          <img
            src="/logo.png"
            alt=""
            className="w-10 h-10 object-contain rounded-lg mix-blend-multiply group-hover:scale-105 transition-transform"
          />
          <div className="text-left">
            <div className="text-base font-extrabold tracking-tight text-[#004B8D] leading-none">
              {SITE_CONFIG.appName}
            </div>
            <div className="hidden min-[400px]:block text-[10px] font-medium text-slate-500 mt-0.5 leading-none">
              Kolkata Transit Planner
            </div>
          </div>
        </a>

        {/* Desktop nav: narrower screens use the menu, as the links would not fit. */}
        <nav aria-label="Main" className="hidden lg:flex items-center gap-1">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.id}
              {...linkTo(item.id)}
              className={`whitespace-nowrap px-3 py-2 rounded-xl text-sm font-semibold transition ${
                activePage === item.id
                  ? 'bg-[#004B8D]/10 text-[#004B8D]'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <a
            {...linkTo('planner')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#004B8D] hover:bg-[#003a6e] text-white px-4 py-2.5 text-xs font-bold shadow-sm transition"
          >
            Plan a Trip
            <ArrowRight className="hidden min-[360px]:block w-3.5 h-3.5" />
          </a>
          <button
            ref={toggleRef}
            onClick={() => setMenuOpen((v) => !v)}
            className="lg:hidden relative w-11 h-11 -mr-2 rounded-xl text-slate-600 hover:bg-slate-100 transition flex items-center justify-center"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="site-menu"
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

      {/* Catches taps outside the menu, so they close it without pressing what is below. */}
      {menuOpen && (
        <div
          onClick={() => setMenuOpen(false)}
          className="lg:hidden absolute inset-x-0 top-full h-[100dvh] bg-slate-900/20"
        />
      )}

      {/* Lies over the page instead of pushing it down. */}
      <nav
        id="site-menu"
        aria-label="Menu"
        className={`lg:hidden absolute inset-x-0 top-full border-t border-slate-100 bg-white shadow-lg max-h-[calc(100dvh-4rem)] overflow-y-auto transition duration-200 ease-out ${
          menuOpen ? 'visible opacity-100 translate-y-0' : 'invisible opacity-0 -translate-y-2'
        }`}
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3">
          <ul className="sm:grid sm:grid-cols-2 sm:gap-x-4">
            {NAV_ITEMS.map((item) => (
              <li key={item.id}>
                <a
                  {...linkTo(item.id)}
                  className={`block px-3 py-3 rounded-xl text-sm font-semibold transition ${
                    activePage === item.id
                      ? 'bg-[#004B8D]/10 text-[#004B8D]'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
          <ul className="mt-2 pt-2 border-t border-slate-100 grid grid-cols-2 gap-x-4">
            {MORE_ITEMS.map((item) => (
              <li key={item.id}>
                <a
                  {...linkTo(item.id)}
                  className={`block px-3 py-2.5 rounded-xl text-[13px] transition ${
                    activePage === item.id
                      ? 'bg-[#004B8D]/10 text-[#004B8D] font-semibold'
                      : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>
    </header>
  );
}
