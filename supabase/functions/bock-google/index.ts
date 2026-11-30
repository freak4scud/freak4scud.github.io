// Heute hab ich Bock auf!: Google-Bewertungen auf Knopfdruck, mit Kostenbremse.
// - Ergebnis 7 Tage geteilt im Zwischenspeicher (bock_google_cache): gleiche Suche in derselben Gegend kostet nichts.
// - Monatsdeckel (bock_google_usage, Funktion bock_google_take): ist er erreicht, antwortet die Funktion mit
//   "skipped" und Google bleibt bis zum Monatsersten aus. Standard 900 Abfragen, also unter dem Freikontingent.
// - Keine Fotos: jedes Google-Foto wäre eine eigene, kostenpflichtige Abfrage.
// Schlüssel: Secret GOOGLE_PLACES_KEY, sonst der (ohnehin öffentliche) Browser-Schlüssel der App aus der Anfrage.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const CACHE_DAYS = 7;
const MONTHLY_CAP = Number(Deno.env.get('GOOGLE_MONTHLY_CAP') ?? 900);
const REFERER = Deno.env.get('GOOGLE_REFERER') ?? 'https://freak4scud.github.io/';
const FIELDS = [
  'places.id', 'places.displayName', 'places.formattedAddress', 'places.location', 'places.rating',
  'places.userRatingCount', 'places.types', 'places.primaryType', 'places.primaryTypeDisplayName',
  'places.regularOpeningHours.weekdayDescriptions', 'places.currentOpeningHours.openNow', 'places.reviews',
  'places.googleMapsUri', 'places.websiteUri', 'places.nationalPhoneNumber', 'places.businessStatus',
].join(',');
const RADIUS_STEPS_KM = [1, 2, 5, 10, 20, 50];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  let body: { queries?: string[]; lat?: number; lon?: number; radiusM?: number; key?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Ungültige Anfrage' }, 400);
  }
  const queries = (Array.isArray(body.queries) ? body.queries : []).map((q) => String(q).trim().slice(0, 80)).filter(Boolean).slice(0, 3);
  const lat = Number(Number(body.lat).toFixed(2));
  const lon = Number(Number(body.lon).toFixed(2));
  if (!queries.length || !Number.isFinite(lat) || !Number.isFinite(lon)) return json({ error: 'queries, lat und lon fehlen' }, 400);
  const radiusKm = RADIUS_STEPS_KM.find((r) => r * 1000 >= Number(body.radiusM ?? 2000)) ?? 50;
  const cacheKey = `${queries.join('+').toLowerCase()}|${lat}|${lon}|${radiusKm}`;
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const since = new Date(Date.now() - CACHE_DAYS * 864e5).toISOString();
  const { data: hit } = await db.from('bock_google_cache').select('places, created_at').eq('key', cacheKey).gte('created_at', since).maybeSingle();
  if (hit) return json({ places: hit.places, cached: true, fetchedAt: hit.created_at });

  const key = Deno.env.get('GOOGLE_PLACES_KEY') || String(body.key ?? '');
  if (!key) return json({ places: [], skipped: 'kein Google-Schlüssel hinterlegt' });

  const { data: allowed, error: capErr } = await db.rpc('bock_google_take', { n: queries.length, cap: MONTHLY_CAP });
  if (capErr) return json({ places: [], error: 'Zähler nicht erreichbar' }, 502);
  if (!allowed) return json({ places: [], skipped: 'Monatskontingent für Google erreicht, ab dem 1. wieder da' });

  const results = await Promise.allSettled(
    queries.map(async (textQuery) => {
      const r = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELDS, Referer: REFERER },
        body: JSON.stringify({
          textQuery,
          languageCode: 'de',
          pageSize: 20,
          locationBias: { circle: { center: { latitude: lat, longitude: lon }, radius: Math.min(radiusKm * 1000, 50000) } },
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) throw new Error(`Google ${r.status}: ${(await r.text()).slice(0, 200)}`);
      const j = (await r.json()) as { places?: Record<string, unknown>[] };
      return (j.places ?? []).map((p) => ({ ...p, queryUsed: textQuery }));
    }),
  );
  const ok = results.filter((r): r is PromiseFulfilledResult<Record<string, unknown>[]> => r.status === 'fulfilled');
  if (!ok.length) return json({ places: [], error: String((results[0] as PromiseRejectedResult).reason?.message ?? 'Google nicht erreichbar') }, 502);
  const seen = new Set<string>();
  const places = ok.flatMap((r) => r.value).filter((p) => (seen.has(String(p.id)) ? false : (seen.add(String(p.id)), true)));
  await db.from('bock_google_cache').upsert({ key: cacheKey, places, created_at: new Date().toISOString() });
  return json({ places, cached: false, fetchedAt: new Date().toISOString() });
});
