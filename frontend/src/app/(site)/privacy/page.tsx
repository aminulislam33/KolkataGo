import { pageMetadata } from '../../../lib/seo';
import { PrivacyPage } from '../../../components/LegalPages';

export const metadata = pageMetadata('privacy');

export default function Page() {
  return <PrivacyPage />;
}
