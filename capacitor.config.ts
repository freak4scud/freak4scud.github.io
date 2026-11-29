import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'de.heutehabichbockauf.app',
  appName: 'Bock auf',
  webDir: 'dist',
  backgroundColor: '#3f5b60',
  android: { backgroundColor: '#3f5b60' },
  ios: { backgroundColor: '#3f5b60', contentInset: 'never' },
};

export default config;
