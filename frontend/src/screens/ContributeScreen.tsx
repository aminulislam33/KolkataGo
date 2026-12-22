'use client';

import { ContributePage } from '../components/ContributePage';
import { useAppState } from '../state/AppState';

export function ContributeScreen() {
  const { network, navigate } = useAppState();
  return <ContributePage network={network} onOpenRoutes={() => navigate('routes')} />;
}
