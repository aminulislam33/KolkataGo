'use client';

import { RoutesDirectoryPage } from '../components/RoutesDirectoryPage';
import { useAppState } from '../state/AppState';

export function DirectoryScreen({ initialMode }: { initialMode: 'bus' | 'metro' }) {
  const { network, slowNetwork, setOrigin, setDestination, navigate } = useAppState();
  return (
    <RoutesDirectoryPage
      network={network}
      slowNetwork={slowNetwork}
      initialMode={initialMode}
      onPlanRoute={(from, to) => {
        setOrigin(from);
        setDestination(to);
        navigate('planner');
      }}
      onOpenPlanner={() => navigate('planner')}
      onOpenContribute={() => navigate('contribute')}
    />
  );
}
