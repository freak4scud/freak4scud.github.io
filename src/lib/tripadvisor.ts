import type { Place } from '../../shared/types';
import type { Intent } from '../../shared/intents';
import { mapTripadvisor, type TaDetails } from '../../shared/tripadvisor';
import { ApifySkipped } from './apify';

const URL_BASE: string = import.meta.env.VITE_SUPABASE_URL ?? '';
const ANON: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';

/** Tripadvisor über unsere Supabase-Funktion bock-tripadvisor (der Schlüssel bleibt dort). */
export const HAS_TRIPADVISOR = !!URL_BASE && !!ANON && import.meta.env.VITE_TRIPADVISOR !== '0';

export async function searchTripadvisor(intent: Intent, q: string, lat: number, lon: number, radiusM: number): Promise<Place[]> {
  const term = intent.yelpTerm || q;
  const r = await fetch(`${URL_BASE}/functions/v1/bock-tripadvisor`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: ANON, Authorization: `Bearer ${ANON}` },
    body: JSON.stringify({ q: term, lat, lon, radiusM }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await r.json().catch(() => null)) as { details?: TaDetails[]; skipped?: string; error?: string } | null;
  if (r.status === 404) throw new ApifySkipped('noch nicht eingerichtet');
  if (!r.ok || !body) throw new Error(body?.error ?? `Tripadvisor ${r.status}`);
  if (body.skipped) throw new ApifySkipped(body.skipped);
  return mapTripadvisor(body.details ?? [], term);
}
