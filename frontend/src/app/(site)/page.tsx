import { SITE_CONFIG } from '../../config/site';
import { pageMetadata } from '../../lib/seo';
import { HomeScreen } from '../../screens/InfoScreens';

export const metadata = pageMetadata('home');

const STRUCTURED_DATA = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: SITE_CONFIG.appName,
  url: SITE_CONFIG.url,
  description: metadata.description,
  applicationCategory: 'TravelApplication',
  operatingSystem: 'Any',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
  author: { '@type': 'Person', name: SITE_CONFIG.developer.name },
};

export default function Page() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA) }}
      />
      <HomeScreen />
    </>
  );
}
