import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Inter } from 'next/font/google';
import { ServiceWorker } from '../components/ServiceWorker';
import { SITE_CONFIG } from '../config/site';
import { CATCH_INSTALL_PROMPT } from '../lib/installPrompt';
import { AppStateProvider } from '../state/AppState';
import './globals.css';

const inter = Inter({ subsets: ['latin'], display: 'swap', variable: '--font-inter' });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_CONFIG.url),
  title: SITE_CONFIG.appName,
  applicationName: SITE_CONFIG.appName,
  manifest: '/manifest.webmanifest',
  icons: {
    icon: { url: '/icon-192.png', type: 'image/png', sizes: '192x192' },
    apple: { url: '/apple-touch-icon.png', sizes: '180x180' },
  },
  appleWebApp: { capable: true, title: SITE_CONFIG.appName, statusBarStyle: 'default' },
  other: { 'apple-mobile-web-app-capable': 'yes' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#004B8D',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: CATCH_INSTALL_PROMPT }} />
      </head>
      <body className="bg-slate-50 text-slate-900 antialiased">
        <AppStateProvider>{children}</AppStateProvider>
        <ServiceWorker />
      </body>
    </html>
  );
}
