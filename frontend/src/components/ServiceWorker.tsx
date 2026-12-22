'use client';

import { useEffect } from 'react';
import { isNativeApp } from '../lib/native';

/** Makes the website installable. The Android app has its files built in and does not need it. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || isNativeApp()) return;
    navigator.serviceWorker?.register('/sw.js').catch(() => {});
  }, []);
  return null;
}
