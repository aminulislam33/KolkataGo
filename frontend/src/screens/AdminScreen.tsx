'use client';

import dynamic from 'next/dynamic';
import { useAppState } from '../state/AppState';

// Reads the saved token while rendering, so it only runs in the browser.
const AdminPage = dynamic(() => import('../components/AdminPage'), { ssr: false });

export function AdminScreen() {
  const { network } = useAppState();
  return <AdminPage network={network} />;
}
