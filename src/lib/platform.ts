/** Where the app runs: website, installed PWA or native app (Capacitor). */
export const WEB_URL = 'https://heute-hab-ich-bock-auf.netlify.app';

export const isNative = typeof window !== 'undefined' && !!(window as any).Capacitor?.isNativePlatform?.();

export const isStandalone =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true);

/** In the native app the files come from the device, so the API lives on the website. */
const API_BASE: string = (import.meta.env.VITE_API_BASE as string | undefined) ?? (isNative ? WEB_URL : '');

export function apiUrl(path: string): string {
  return path.startsWith('/api/') ? API_BASE + path : path;
}

/** Where login links in e-mails should lead back to. */
export const loginRedirect = isNative ? `${WEB_URL}/app` : `${typeof window !== 'undefined' ? window.location.origin : WEB_URL}/app`;
