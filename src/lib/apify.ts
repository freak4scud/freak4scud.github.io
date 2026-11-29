import type { Place } from '../../shared/types';
import type { Intent } from '../../shared/intents';
import { mapApifyPlaces, type ApifyPlace } from '../../shared/apify';

const URL_BASE: string = import.meta.env.VITE_SUPABASE_URL ?? '';
const ANON: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';

/** Google-Maps-Daten über Apify, abgefragt über unsere Supabase-Funktion (der Apify-Token bleibt dort). */
export const HAS_APIFY = !!URL_BASE && !!ANON && import.meta.env.VITE_APIFY !== '0';

export class ApifySkipped extends Error {}

export async function searchApify(intent: Intent, q: string, lat: number, lon: number, radiusM: number): Promise<Place[]> {
  const query = intent.googleQuery || q;
  const r = await fetch(`${URL_BASE}/functions/v1/bock-apify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${ANON}` },
    body: JSON.stringify({ q: query, lat, lon, radiusM }),
    signal: AbortSignal.timeout(80_000),
  });
  const body = (await r.json().catch(() => null)) as { places?: ApifyPlace[]; skipped?: string; error?: string } | null;
  if (!r.ok || !body) throw new Error(body?.error ?? `Google Maps (Apify) ${r.status}`);
  if (body.skipped) throw new ApifySkipped(body.skipped);
  return mapApifyPlaces(body.places ?? [], intent, query);
}
