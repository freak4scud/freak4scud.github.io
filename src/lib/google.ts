import type { Place } from '../../shared/types';
import type { Intent } from '../../shared/intents';
import { googleQueries, mapGooglePlaces, type GPlace } from '../../shared/google';
import { ApifySkipped } from './apify';

/**
 * Browser key for Google Maps + Places (New). It is restricted to our websites in the
 * Google Cloud console, so it may be shipped in the app. Without it, the app uses OSM only.
 */
export const GOOGLE_KEY: string = import.meta.env.VITE_GOOGLE_MAPS_KEY ?? '';
export const HAS_GOOGLE = GOOGLE_KEY.length > 0;

const URL_BASE: string = import.meta.env.VITE_SUPABASE_URL ?? '';
const ANON: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';
/** Google-Karte statt OpenStreetMap-Karte. Aus, weil jede Kartenansicht bei Google bezahlt wird. */
export const GOOGLE_MAP = HAS_GOOGLE && import.meta.env.VITE_GOOGLE_MAP === '1';
/** Google-Bewertungen auf Knopfdruck über die Supabase-Funktion bock-google (Zwischenspeicher + Monatsdeckel). */
export const HAS_GOOGLE_RATINGS = HAS_GOOGLE && !!URL_BASE && !!ANON;

/**
 * Google-Bewertungen für eine Suche. Läuft über bock-google: gleiche Suche in derselben Gegend kommt 7 Tage
 * aus dem geteilten Zwischenspeicher, und ist das Monatskontingent erreicht, kommt ApifySkipped.
 */
export async function searchGoogle(intent: Intent, lat: number, lon: number, radiusM: number): Promise<Place[]> {
  const queries = googleQueries(intent);
  const r = await fetch(`${URL_BASE}/functions/v1/bock-google`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${ANON}` },
    body: JSON.stringify({ queries, lat, lon, radiusM, key: GOOGLE_KEY }),
    signal: AbortSignal.timeout(25_000),
  });
  const body = (await r.json().catch(() => null)) as { places?: (GPlace & { queryUsed?: string })[]; skipped?: string; error?: string } | null;
  if (!r.ok || !body) throw new Error(body?.error ?? `Google ${r.status}`);
  if (body.skipped) throw new ApifySkipped(body.skipped);
  return (body.places ?? []).flatMap((g) => mapGooglePlaces([g], intent, g.queryUsed ?? queries[0]));
}

/* eslint-disable @typescript-eslint/no-explicit-any */
let mapsLoader: Promise<any> | null = null;

/** Loads the Google Maps JavaScript API once and returns the `google.maps` namespace. */
export function loadGoogleMaps(): Promise<any> {
  if (mapsLoader) return mapsLoader;
  mapsLoader = new Promise((resolve, reject) => {
    const w = window as any;
    if (w.google?.maps?.Map) return resolve(w.google.maps);
    const cb = `__gmapsReady${Date.now()}`;
    w[cb] = () => resolve(w.google.maps);
    const s = document.createElement('script');
    const p = new URLSearchParams({ key: GOOGLE_KEY, v: 'weekly', language: 'de', region: 'DE', callback: cb });
    s.src = `https://maps.googleapis.com/maps/api/js?${p}`;
    s.async = true;
    s.onerror = () => {
      mapsLoader = null;
      reject(new Error('Google Maps nicht erreichbar'));
    };
    document.head.appendChild(s);
  });
  return mapsLoader;
}
