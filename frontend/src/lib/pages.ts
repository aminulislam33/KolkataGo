import type { AppPage } from '../types/transit';

export function pathFor(page: AppPage): string {
  return page === 'home' ? '/' : `/${page}`;
}

const PAGES: ReadonlySet<string> = new Set<AppPage>([
  'planner',
  'routes',
  'metro',
  'contribute',
  'about',
  'data',
  'contact',
  'features',
  'rules',
  'privacy',
  'terms',
  'support',
  'admin',
]);

/** Undefined for addresses that are not a page. */
export function pageFromPath(pathname: string): AppPage | undefined {
  const name = pathname.replace(/^\/|\/$/g, '');
  if (name === '') return 'home';
  return PAGES.has(name) ? (name as AppPage) : undefined;
}

const HASH_ALIASES: Record<string, AppPage> = {
  app: 'planner',
  buses: 'routes',
  bus: 'routes',
  add: 'contribute',
  review: 'contribute',
  legal: 'terms',
};

/** Pages used to live at addresses such as `/#routes`; shared links and bookmarks still do. */
export function pageFromLegacyHash(hash: string): AppPage | undefined {
  const name = hash.replace('#', '').toLowerCase();
  return HASH_ALIASES[name] ?? (PAGES.has(name) ? (name as AppPage) : undefined);
}
