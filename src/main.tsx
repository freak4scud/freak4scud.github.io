import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { Landing } from './components/Landing';
import { isNative, isStandalone } from './lib/platform';
import './styles.css';

// Webseite unter "/", die Such-App unter "/app". Installierte App und native App starten direkt in der Suche.
const path = window.location.pathname;
const showApp = isNative || isStandalone || path.startsWith('/app');
if (!showApp && path !== '/') window.history.replaceState(null, '', '/');

createRoot(document.getElementById('root')!).render(<React.StrictMode>{showApp ? <App /> : <Landing />}</React.StrictMode>);

if (!isNative && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
