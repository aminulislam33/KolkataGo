import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteShell } from '../components/SiteShell';

export const metadata: Metadata = { title: 'Page not found | Kolkata Go' };

export default function NotFound() {
  return (
    <SiteShell>
      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-20 text-center">
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">Page not found</h1>
        <p className="mt-2 text-slate-600">This address does not exist, or the page has moved.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-3 text-sm font-bold text-[#004B8D]">
          <Link href="/planner" className="hover:underline">
            Plan a trip
          </Link>
          <Link href="/routes" className="hover:underline">
            Browse bus routes
          </Link>
          <Link href="/" className="hover:underline">
            Go to the home page
          </Link>
        </div>
      </main>
    </SiteShell>
  );
}
