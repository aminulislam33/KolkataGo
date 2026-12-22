import type { Metadata } from 'next';
import type { AppPage } from '../types/transit';
import { SITE_CONFIG } from '../config/site';
import { pathFor } from './pages';

/** Title and description of each page in search results and shared links. */
const PAGE_SEO: Record<Exclude<AppPage, 'admin'>, { title: string; description: string }> = {
  home: {
    title: 'Kolkata Go: Kolkata Metro, Bus, Train & Auto Route Planner',
    description:
      'Plan a trip across Kolkata by Metro, suburban train, bus, minibus and shared auto. Compare time and fare, look up bus routes, and see commuter reports.',
  },
  planner: {
    title: 'Kolkata Trip Planner: Metro, Bus, Train & Auto',
    description:
      'Find the fastest, cheapest or most comfortable way across Kolkata by Metro, suburban train, bus, minibus and shared auto, from any street or landmark.',
  },
  routes: {
    title: 'Kolkata Bus Routes: Numbers, Stops & Maps',
    description:
      'Search Kolkata and Howrah bus and minibus routes by number, name or stop. See every stop in order, with the route on a map.',
  },
  metro: {
    title: 'Kolkata Metro Lines, Stations & Interchanges',
    description:
      'Browse the Blue, Green, Orange, Purple and Yellow lines of Kolkata Metro, with their stations in order and where to change.',
  },
  contribute: {
    title: 'Add or Correct a Kolkata Bus or Auto Route',
    description:
      'Know a bus or shared auto route that is missing or wrong? Submit it, and review what other Kolkata commuters have added.',
  },
  features: {
    title: 'Features',
    description:
      'What you can do with Kolkata Go: plan trips, browse bus and Metro routes, see train times and report disruptions. And what it cannot do.',
  },
  about: {
    title: 'About',
    description:
      'Kolkata Go is an independent project that brings Kolkata’s Metro, suburban trains, buses, minibuses and shared autos together in one planner.',
  },
  data: {
    title: 'Where Our Data Comes From',
    description:
      'The sources behind Kolkata Go’s Metro, train, bus and auto routes, how they were collected, which areas are covered and how accurate they are.',
  },
  contact: {
    title: 'Contact',
    description:
      'Report a wrong stop or a missing Kolkata bus or auto route, or get in touch with the developer of Kolkata Go.',
  },
  support: {
    title: 'Buy Me a Coffee',
    description: 'Support Kolkata Go, a free and independent Kolkata trip planner, with a small UPI payment.',
  },
  rules: {
    title: 'Community Rules',
    description: 'The rules for reports, route submissions and votes on Kolkata Go.',
  },
  privacy: {
    title: 'Privacy Policy',
    description: 'What Kolkata Go collects, why, where it is stored and for how long.',
  },
  terms: {
    title: 'Terms of Use',
    description: 'The terms for using Kolkata Go, and the credits for its map and transport data.',
  },
};

export const INDEXED_PAGES = Object.keys(PAGE_SEO) as (keyof typeof PAGE_SEO)[];

export function pageMetadata(page: keyof typeof PAGE_SEO): Metadata {
  const { title, description } = PAGE_SEO[page];
  const fullTitle = title.includes(SITE_CONFIG.appName) ? title : `${title} | ${SITE_CONFIG.appName}`;
  const url = pathFor(page);
  const image = { url: '/og-image.jpg', width: 1200, height: 630, alt: SITE_CONFIG.appName };
  return {
    title: fullTitle,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      siteName: SITE_CONFIG.appName,
      locale: 'en_IN',
      title: fullTitle,
      description,
      url,
      images: [image],
    },
    twitter: { card: 'summary_large_image', title: fullTitle, description, images: [image] },
  };
}
