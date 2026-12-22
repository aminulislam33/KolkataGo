import { pageMetadata } from '../../../lib/seo';
import { TermsPage } from '../../../components/LegalPages';

export const metadata = pageMetadata('terms');

export default function Page() {
  return <TermsPage />;
}
