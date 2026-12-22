import { pageMetadata } from '../../../lib/seo';
import { DirectoryScreen } from '../../../screens/DirectoryScreen';

export const metadata = pageMetadata('routes');

export default function Page() {
  return <DirectoryScreen initialMode="bus" />;
}
