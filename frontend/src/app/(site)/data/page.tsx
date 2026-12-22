import { pageMetadata } from '../../../lib/seo';
import { DataScreen } from '../../../screens/InfoScreens';

export const metadata = pageMetadata('data');

export default function Page() {
  return <DataScreen />;
}
