import { pageMetadata } from '../../../lib/seo';
import { RulesPage } from '../../../components/LegalPages';

export const metadata = pageMetadata('rules');

export default function Page() {
  return <RulesPage />;
}
