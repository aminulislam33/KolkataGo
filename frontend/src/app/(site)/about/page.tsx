import { pageMetadata } from '../../../lib/seo';
import { AboutScreen } from '../../../screens/InfoScreens';

export const metadata = pageMetadata('about');

export default function Page() {
  return <AboutScreen />;
}
