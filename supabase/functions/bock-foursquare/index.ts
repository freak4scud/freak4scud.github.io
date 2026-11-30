// Heute hab ich Bock auf!: Foursquare Places (Bewertungen, Tipps, Fotos) für die statische App.
// Der Schlüssel liegt nur hier als Secret FOURSQUARE_API_KEY, nie in der App.
// Kosten-Bremsen: Ergebnis 7 Tage im Zwischenspeicher (Tabelle bock_foursquare_cache), Tageslimit an Abfragen.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const CACHE_DAYS = 7;
const DAILY_CALLS = Number(Deno.env.get('FOURSQUARE_DAILY_CALLS') ?? 300);
const FIELDS = 'fsq_place_id,name,latitude,longitude,location,categories,rating,stats,photos,tips,website,tel';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  let body: { q?: string; lat?: number; lon?: number; radiusM?: number };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Ungültige Anfrage' }, 400);
  }
  const q = String(body.q ?? '').trim().slice(0, 80);
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  const radiusM = Math.min(Math.max(Number(body.radiusM ?? 2000), 50), 100_000);
  if (!q || !Number.isFinite(lat) || !Number.isFinite(lon)) return json({ error: 'q, lat und lon fehlen' }, 400);

  const key = `${q.toLowerCase()}|${lat.toFixed(3)}|${lon.toFixed(3)}|${Math.round(radiusM)}`;
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const since = new Date(Date.now() - CACHE_DAYS * 864e5).toISOString();
  const { data: hit } = await db.from('bock_foursquare_cache').select('results, created_at').eq('key', key).gte('created_at', since).maybeSingle();
  if (hit) return json({ results: hit.results, cached: true, fetchedAt: hit.created_at });

  // Vorerst aus (30.11.: Foursquare verlangt bezahltes Guthaben). Einschalten mit Secret FOURSQUARE_ENABLED=1.
  if (Deno.env.get('FOURSQUARE_ENABLED') !== '1') return json({ results: [], skipped: 'Foursquare ist ausgeschaltet' });
  const token = Deno.env.get('FOURSQUARE_API_KEY');
  if (!token) return json({ results: [], skipped: 'Foursquare-Schlüssel fehlt (Secret FOURSQUARE_API_KEY)' });

  const dayAgo = new Date(Date.now() - 864e5).toISOString();
  const { count } = await db.from('bock_foursquare_cache').select('key', { count: 'exact', head: true }).gte('created_at', dayAgo);
  if ((count ?? 0) >= DAILY_CALLS) return json({ results: [], skipped: 'Tageslimit für Foursquare-Abfragen erreicht' });

  const p = new URLSearchParams({ query: q, ll: `${lat},${lon}`, radius: String(Math.round(radiusM)), limit: '50', fields: FIELDS });
  let r: Response;
  try {
    r = await fetch(`https://places-api.foursquare.com/places/search?${p}`, {
      headers: { Authorization: `Bearer ${token}`, 'X-Places-Api-Version': '2025-06-17', Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    return json({ results: [], error: `Foursquare nicht erreichbar (${(e as Error).message})` }, 502);
  }
  if (!r.ok) return json({ results: [], error: `Foursquare ${r.status}: ${(await r.text()).slice(0, 200)}` }, 502);
  const results = ((await r.json()) as { results?: unknown[] }).results ?? [];
  await db.from('bock_foursquare_cache').upsert({ key, results, created_at: new Date().toISOString() });
  return json({ results, cached: false, fetchedAt: new Date().toISOString() });
});
