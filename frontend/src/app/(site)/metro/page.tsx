import { pageMetadata } from '../../../lib/seo';
import { DirectoryScreen } from '../../../screens/DirectoryScreen';

export const metadata = pageMetadata('metro');

export default function Page() {
  return <DirectoryScreen initialMode="metro" />;
}
