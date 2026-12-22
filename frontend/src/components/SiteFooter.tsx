import type { AppPage, SiteStats } from '../types/transit';
import { SITE_CONFIG } from '../config/site';

const LINK_GROUPS: { title: string; links: { id: AppPage; label: string }[] }[] = [
  {
    title: 'Explore',
    links: [
      { id: 'planner', label: 'Trip Planner' },
      { id: 'routes', label: 'Bus Routes' },
      { id: 'metro', label: 'Metro' },
      { id: 'contribute', label: 'Contribute' },
    ],
  },
  {
    title: 'Learn',
    links: [
      { id: 'features', label: 'Features' },
      { id: 'about', label: 'About' },
      { id: 'data', label: 'Data' },
      { id: 'contact', label: 'Contact' },
      { id: 'support', label: 'Buy me a coffee' },
    ],
  },
  {
    title: 'Rules & Legal',
    links: [
      { id: 'rules', label: 'Community Rules' },
      { id: 'privacy', label: 'Privacy Policy' },
      { id: 'terms', label: 'Terms of Use' },
    ],
  },
];

/** Shown next to submit buttons. Opens in a new tab so nothing typed is lost. */
export function SubmissionNotice({ children }: { children?: string }) {
  const link = 'underline underline-offset-2 hover:text-[#004B8D]';
  return (
    <p className="text-[11px] text-slate-500 leading-relaxed">
      {children} By submitting you agree to the{' '}
      <a href="#rules" target="_blank" className={link}>
        Community Rules
      </a>{' '}
      and{' '}
      <a href="#terms" target="_blank" className={link}>
        Terms
      </a>
      . See the{' '}
      <a href="#privacy" target="_blank" className={link}>
        Privacy Policy
      </a>
      .
    </p>
  );
}

interface SiteFooterProps {
  stats: SiteStats | null;
  onNavigate: (page: AppPage) => void;
}

export function SiteFooter({ stats, onNavigate }: SiteFooterProps) {
  return (
    <footer className="border-t border-slate-200/80 bg-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 text-xs text-slate-500">
        <div className="flex flex-col sm:flex-row justify-between gap-8">
          <div className="space-y-2 max-w-xs">
            <div className="flex items-center gap-2">
              <img
                src="/logo.png"
                alt=""
                className="w-6 h-6 object-contain mix-blend-multiply shrink-0"
              />
              <span className="font-semibold text-[#004B8D]">{SITE_CONFIG.appName}</span>
              <span className="rounded-full bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                v{stats?.appVersion ?? SITE_CONFIG.appVersion}
              </span>
            </div>
            <p className="leading-relaxed">
              An independent project, not run by or linked to any transport operator or government
              body.
            </p>
            {stats && <p>{stats.visitorCount.toLocaleString()} visits</p>}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-10 gap-y-6">
            {LINK_GROUPS.map((group) => (
              <nav key={group.title} aria-label={group.title}>
                <div className="font-bold text-slate-700 mb-1">{group.title}</div>
                <ul>
                  {group.links.map((link) => (
                    <li key={link.id}>
                      <a
                        href={`#${link.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          onNavigate(link.id);
                        }}
                        className="inline-block py-1.5 hover:text-[#004B8D] hover:underline"
                      >
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>
        <p className="mt-6 pt-4 border-t border-slate-100">
          Map data ©{' '}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
            className="underline hover:text-[#004B8D]"
          >
            OpenStreetMap contributors
          </a>
          , available under the Open Database License.
        </p>
      </div>
    </footer>
  );
}
