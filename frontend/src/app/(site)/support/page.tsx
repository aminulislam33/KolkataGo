import { pageMetadata } from '../../../lib/seo';
import { SupportPage } from '../../../components/SupportPage';

export const metadata = pageMetadata('support');

export default function Page() {
  return <SupportPage />;
}
