import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

// The VITE_ names are the ones already set on Vercel and in Android builds.
const apiBase = process.env.NEXT_PUBLIC_API_BASE || process.env.VITE_API_BASE;
const cartoKey = process.env.NEXT_PUBLIC_CARTO_API_KEY || process.env.VITE_CARTO_API_KEY;

export default function config(phase: string): NextConfig {
  const isDev = phase === PHASE_DEVELOPMENT_SERVER;
  if (process.env.VERCEL && !apiBase) {
    throw new Error('Set NEXT_PUBLIC_API_BASE to the backend URL ending in /api.');
  }
  return {
    env: {
      NEXT_PUBLIC_API_BASE: apiBase || (isDev ? 'http://127.0.0.1:8080/api' : '/api'),
      NEXT_PUBLIC_CARTO_API_KEY: cartoKey?.trim() ?? '',
    },
    images: { unoptimized: true },
    ...(isDev
      ? { allowedDevOrigins: ['127.0.0.1'] }
      : // Plain files in `out/`, served by Vercel and bundled into the Android app.
        { output: 'export' as const }),
  };
}
