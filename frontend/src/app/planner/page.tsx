import { pageMetadata } from '../../lib/seo';
import { PlannerScreen } from '../../screens/PlannerScreen';

export const metadata = pageMetadata('planner');

export default function Page() {
  return <PlannerScreen />;
}
