'use client';

import { useEffect } from 'react';
import { HomePage } from '../components/HomePage';
import { AboutPage, ContactPage, DataCredibilityPage } from '../components/InfoPages';
import { isNativeApp } from '../lib/native';
import { pageFromPath } from '../lib/pages';
import { useAppState } from '../state/AppState';

export function HomeScreen() {
  const { stats, navigate } = useAppState();
  useEffect(() => {
    // The Android app answers every freshly opened address with this page. Go through the old
    // style of address, which opens the right one from here.
    const page = pageFromPath(window.location.pathname);
    if (page && page !== 'home' && isNativeApp()) window.location.replace(`/#${page}`);
  }, []);
  return <HomePage stats={stats} onNavigate={navigate} />;
}

export function AboutScreen() {
  const { stats, navigate } = useAppState();
  return <AboutPage stats={stats} onNavigate={navigate} />;
}

export function DataScreen() {
  const { stats, navigate } = useAppState();
  return <DataCredibilityPage stats={stats} onNavigate={navigate} />;
}

export function ContactScreen() {
  const { stats, navigate } = useAppState();
  return <ContactPage stats={stats} onNavigate={navigate} />;
}
