// Heute hab ich Bock auf!: Google-Maps-Daten über Apify (Actor compass/crawler-google-places).
// Der Apify-Token liegt nur hier als Secret APIFY_TOKEN, nie in der App.
// Kosten-Bremsen: max. 20 Orte pro Lauf, Ergebnis 7 Tage im Zwischenspeicher, Tageslimit an Läufen.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const CACHE_DAYS = 7;
const MAX_PLACES = Number(Deno.env.get('APIFY_MAX_PLACES') ?? 20);
const DAILY_RUNS = Number(Deno.env.get('APIFY_DAILY_RUNS') ?? 40);
const MAX_USD_PER_RUN = Deno.env.get('APIFY_MAX_USD_PER_RUN') ?? '0.25';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const RADIUS_STEPS_KM = [1, 2, 5, 10, 20];

/** Only the fields the app shows, so the cache stays small. */
function slim(it: Record<string, any>) {
  return {
    placeId: it.placeId,
    title: it.title,
    categoryName: it.categoryName,
    categories: it.categories,
    address: it.address,
    location: it.location,
    totalScore: it.totalScore,
    reviewsCount: it.reviewsCount,
    url: it.url,
    website: it.website,
    phone: it.phone,
    imageUrl: it.imageUrl,
    openingHours: it.openingHours,
    permanentlyClosed: it.permanentlyClosed,
    temporarilyClosed: it.temporarilyClosed,
  };
}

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
  const radiusM = Number(body.radiusM ?? 2000);
  if (!q || !Number.isFinite(lat) || !Number.isFinite(lon)) return json({ error: 'q, lat und lon fehlen' }, 400);

  const radiusKm = RADIUS_STEPS_KM.find((r) => r * 1000 >= radiusM) ?? 20;
  const key = `${q.toLowerCase()}|${lat.toFixed(2)}|${lon.toFixed(2)}|${radiusKm}`;
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const since = new Date(Date.now() - CACHE_DAYS * 864e5).toISOString();
  const { data: hit } = await db.from('bock_apify_cache').select('places, created_at').eq('key', key).gte('created_at', since).maybeSingle();
  if (hit) return json({ places: hit.places, cached: true, fetchedAt: hit.created_at });

  const token = Deno.env.get('APIFY_TOKEN');
  if (!token) return json({ places: [], skipped: 'Apify-Token fehlt (Secret APIFY_TOKEN)' });

  const dayAgo = new Date(Date.now() - 864e5).toISOString();
  const { count } = await db.from('bock_apify_cache').select('key', { count: 'exact', head: true }).gte('created_at', dayAgo);
  if ((count ?? 0) >= DAILY_RUNS) return json({ places: [], skipped: 'Tageslimit für Google-Maps-Abfragen erreicht' });

  const input = {
    searchStringsArray: [q],
    customGeolocation: { type: 'Point', coordinates: [lon, lat], radiusKm },
    language: 'de',
    maxCrawledPlacesPerSearch: MAX_PLACES,
    skipClosedPlaces: true,
    scrapePlaceDetailPage: false,
    maxImages: 0,
    maxReviews: 0,
  };
  const url = `https://api.apify.com/v2/acts/compass~crawler-google-places/run-sync-get-dataset-items?timeout=60&maxTotalChargeUsd=${MAX_USD_PER_RUN}`;
  let r: Response;
  try {
    r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(70_000),
    });
  } catch (e) {
    return json({ places: [], error: `Apify nicht erreichbar (${(e as Error).message})` }, 502);
  }
  if (!r.ok) return json({ places: [], error: `Apify ${r.status}: ${(await r.text()).slice(0, 200)}` }, 502);
  const items = ((await r.json()) as Record<string, any>[]).filter((it) => it.location && it.title).map(slim);
  await db.from('bock_apify_cache').upsert({ key, places: items, created_at: new Date().toISOString() });
  return json({ places: items, cached: false, fetchedAt: new Date().toISOString() });
});
