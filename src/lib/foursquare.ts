import type { Place } from '../../shared/types';
import type { Intent } from '../../shared/intents';
import { mapFoursquare, type FsqPlace } from '../../shared/foursquare';
import { ApifySkipped } from './apify';

const URL_BASE: string = import.meta.env.VITE_SUPABASE_URL ?? '';
const ANON: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';

/** Foursquare über unsere Supabase-Funktion bock-foursquare (der Schlüssel bleibt dort). */
export const HAS_FOURSQUARE = !!URL_BASE && !!ANON && import.meta.env.VITE_FOURSQUARE !== '0';

export async function searchFoursquare(intent: Intent, q: string, lat: number, lon: number, radiusM: number): Promise<Place[]> {
  const term = intent.yelpTerm || q;
  const r = await fetch(`${URL_BASE}/functions/v1/bock-foursquare`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${ANON}` },
    body: JSON.stringify({ q: term, lat, lon, radiusM }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await r.json().catch(() => null)) as { results?: FsqPlace[]; skipped?: string; error?: string } | null;
  if (r.status === 404) throw new ApifySkipped('noch nicht eingerichtet');
  if (!r.ok || !body) throw new Error(body?.error ?? `Foursquare ${r.status}`);
  if (body.skipped) throw new ApifySkipped(body.skipped);
  return mapFoursquare(body.results ?? [], term);
}
