'use client';

import dynamic from 'next/dynamic';
import { Splash } from '../components/Splash';

const PlannerView = dynamic(() => import('../components/PlannerView'), {
  ssr: false,
  loading: Splash,
});

export function PlannerScreen() {
  return <PlannerView />;
}
