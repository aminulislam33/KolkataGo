import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'in.kolkatago.app',
  appName: 'Kolkata Go',
  webDir: 'dist',
  backgroundColor: '#F6F9FC',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#F6F9FC',
  },
};

export default config;
