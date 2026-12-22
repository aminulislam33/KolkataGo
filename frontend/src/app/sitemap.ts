import type { MetadataRoute } from 'next';
import { SITE_CONFIG } from '../config/site';
import { pathFor } from '../lib/pages';
import { INDEXED_PAGES } from '../lib/seo';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  return INDEXED_PAGES.map((page) => ({ url: new URL(pathFor(page), SITE_CONFIG.url).href }));
}
