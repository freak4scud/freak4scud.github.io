import type { Place } from '../../shared/types';
import type { Intent } from '../../shared/intents';
import { GOOGLE_FIELDS, googleQueries, mapGooglePlaces, type GPlace } from '../../shared/google';

/**
 * Browser key for Google Maps + Places (New). It is restricted to our websites in the
 * Google Cloud console, so it may be shipped in the app. Without it, the app uses OSM only.
 */
export const GOOGLE_KEY: string = import.meta.env.VITE_GOOGLE_MAPS_KEY ?? '';
export const HAS_GOOGLE = GOOGLE_KEY.length > 0;

const photoUrl = (name: string) =>
  `https://places.googleapis.com/v1/${name}/media?maxWidthPx=900&key=${encodeURIComponent(GOOGLE_KEY)}`;

/** All Google text searches for one intent, sent at the same time. */
export async function searchGoogle(intent: Intent, lat: number, lon: number, radiusM: number, signal?: AbortSignal): Promise<Place[]> {
  const results = await Promise.allSettled(
    googleQueries(intent).map(async (textQuery) => {
      const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': GOOGLE_KEY, 'X-Goog-FieldMask': GOOGLE_FIELDS },
        body: JSON.stringify({
          textQuery,
          languageCode: 'de',
          pageSize: 20,
          locationBias: { circle: { center: { latitude: lat, longitude: lon }, radius: Math.min(radiusM, 50000) } },
        }),
      });
      if (!r.ok) throw new Error(`Google ${r.status}`);
      const json = (await r.json()) as { places?: GPlace[] };
      return mapGooglePlaces(json.places ?? [], intent, textQuery, photoUrl);
    }),
  );
  const ok = results.filter((r): r is PromiseFulfilledResult<Place[]> => r.status === 'fulfilled');
  if (!ok.length) throw (results[0] as PromiseRejectedResult).reason;
  const seen = new Set<string>();
  return ok.flatMap((r) => r.value).filter((p) => (seen.has(p.key) ? false : (seen.add(p.key), true)));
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
