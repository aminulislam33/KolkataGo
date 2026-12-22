import { pageMetadata } from '../../../lib/seo';
import { FeaturesPage } from '../../../components/LegalPages';

export const metadata = pageMetadata('features');

export default function Page() {
  return <FeaturesPage />;
}
