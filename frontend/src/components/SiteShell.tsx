'use client';

import { useEffect, type ReactNode } from 'react';
import { useAppState } from '../state/AppState';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';

/** Header and footer around every page except the full-screen planner. */
export function SiteShell({ children }: { children: ReactNode }) {
  const { page, stats } = useAppState();

  // Fetch the planner once this page has settled, so that it opens at once.
  useEffect(() => {
    const timer = window.setTimeout(() => void import('./PlannerView').catch(() => {}), 2500);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <SiteHeader activePage={page} />
      <div className="flex-1">{children}</div>
      <SiteFooter stats={stats} />
    </div>
  );
}
