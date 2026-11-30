// Heute hab ich Bock auf!: Tripadvisor-Bewertungen für die statische App.
// Der Schlüssel liegt nur hier als Secret TRIPADVISOR_API_KEY, nie in der App.
// Schnittstelle: Tripadvisor Terra (Nachfolger der Content API, die am 31.08.2026 abgeschaltet wurde).
// Eine Umkreissuche liefert schon Bewertung, Öffnungszeiten usw., Detail-Abfragen sind nicht mehr nötig.
// Kosten-Bremsen: Plan „Discover“ zählt jeden gelieferten Ort (1.000 einmalig gratis, danach ca. 0,015 $).
// Darum: höchstens SIZE Orte je Suche, Ergebnis 7 Tage im Zwischenspeicher (bock_tripadvisor_cache),
// Tageslimit an echten Abfragen. Die Umkreissuche kennt keinen Suchbegriff, also gilt der Speicher je Ort für alle Suchen.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const API = 'https://terra.tripadvisor.com/api';
const CACHE_DAYS = 7;
const SIZE = Math.max(1, Math.min(Number(Deno.env.get('TRIPADVISOR_SIZE') ?? 10), 20));
const DAILY_SEARCHES = Number(Deno.env.get('TRIPADVISOR_DAILY_SEARCHES') ?? 3);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// deno-lint-ignore no-explicit-any
type Any = any;
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
const textOf = (t: Any): string | undefined => str(t) ?? str(t?.value) ?? str(t?.text) ?? str(t?.name);
function pickName(names: Any): string | undefined {
  if (!Array.isArray(names) || !names.length) return textOf(names);
  const de = names.find((n: Any) => /^de/i.test(n?.language ?? n?.locale ?? ''));
  const primary = names.find((n: Any) => n?.primary || n?.is_primary);
  return textOf(de ?? primary ?? names[0]);
}
function firstUrl(urls: Any): string | undefined {
  if (!urls) return undefined;
  if (typeof urls === 'string') return urls;
  for (const k of ['web', 'web_url', 'location', 'location_url', 'tripadvisor', 'url']) if (str(urls[k])) return urls[k];
  for (const v of Object.values(urls)) {
    if (str(v) && /^https?:/.test(v as string)) return v as string;
    const u = textOf(v);
    if (u && /^https?:/.test(u)) return u;
  }
  return undefined;
}

/** Terra-Ort → altes Detail-Format, damit die App unverändert bleibt. */
function toDetails(item: Any) {
  const l = item?.location ?? item;
  const id = String(l?.id ?? l?.location_id ?? '');
  const name = pickName(l?.names) ?? str(l?.name);
  const lat = l?.coordinates?.latitude ?? l?.latitude;
  const lon = l?.coordinates?.longitude ?? l?.longitude;
  if (!id || !name || lat == null || lon == null) return null;
  const overall = l?.traveler_ratings?.overall ?? l?.overall_rating;
  const rating = typeof overall === 'number' ? overall : overall?.rating;
  const count = typeof overall === 'object' ? overall?.count : (l?.review_count ?? l?.num_reviews);
  const cats = (Array.isArray(l?.categories) ? l.categories : []).map((c: Any) => ({ localized_name: c?.display_name ?? c?.id }));
  const addr = Array.isArray(l?.addresses) ? l.addresses[0] : l?.address;
  return {
    location_id: id,
    name,
    latitude: String(lat),
    longitude: String(lon),
    rating: rating != null ? String(rating) : undefined,
    num_reviews: count != null ? String(count) : undefined,
    web_url: str(l?.urls?.tripadvisor?.main) ?? firstUrl(l?.urls?.tripadvisor) ?? firstUrl(l?.urls),
    website: str(l?.urls?.official),
    phone: Array.isArray(l?.phone_numbers) ? l.phone_numbers[0]?.value : undefined,
    address_obj: { address_string: str(addr?.formatted) ?? str(addr) },
    subcategory: cats.length ? cats : [{ localized_name: 'Restaurant' }],
    hours: Array.isArray(l?.opening_hours?.formatted) ? { weekday_text: l.opening_hours.formatted } : undefined,
    price_level: str(l?.price_level),
    photo: str(item?.photo?.photo?.original_size_url),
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
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  const radiusKm = Math.max(0.5, Math.min(Number(body.radiusM ?? 2000) / 1000, 8));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return json({ error: 'lat und lon fehlen' }, 400);

  const key = `terra|${lat.toFixed(2)}|${lon.toFixed(2)}|${radiusKm.toFixed(1)}`;
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const since = new Date(Date.now() - CACHE_DAYS * 864e5).toISOString();
  const { data: hit } = await db.from('bock_tripadvisor_cache').select('details, created_at').eq('key', key).gte('created_at', since).maybeSingle();
  if (hit) return json({ details: hit.details, cached: true, fetchedAt: hit.created_at });

  const token = Deno.env.get('TRIPADVISOR_API_KEY');
  if (!token) return json({ details: [], skipped: 'Tripadvisor-Schlüssel fehlt (Secret TRIPADVISOR_API_KEY)' });

  const dayAgo = new Date(Date.now() - 864e5).toISOString();
  const { count } = await db.from('bock_tripadvisor_cache').select('key', { count: 'exact', head: true }).gte('created_at', dayAgo);
  if ((count ?? 0) >= DAILY_SEARCHES) return json({ details: [], skipped: 'Tageslimit für Tripadvisor-Abfragen erreicht' });

  const headers = { accept: 'application/json', 'X-API-Key': token };
  const p = new URLSearchParams({
    version: '1',
    lat: String(lat),
    lon: String(lon),
    radius: radiusKm.toFixed(1),
    unit: 'KM',
    category: 'RESTAURANT',
    size: String(SIZE),
    sort: 'distance,asc',
  });
  try {
    // Erst die normale Umkreissuche (volle Daten). Ist sie leer (Allowlist), dann der Katalog (Kurzdaten mit Bewertung).
    let r = await fetch(`${API}/locations/nearby?${p}`, { headers, signal: AbortSignal.timeout(10000) });
    let source = 'locations';
    let data: Any[] = [];
    if (r.ok) data = ((await r.json()) as Any).data ?? [];
    if (!r.ok || !data.length) {
      const first = r.ok ? null : `${r.status}: ${(await r.text()).slice(0, 200)}`;
      r = await fetch(`${API}/catalog/locations/nearby?${p}`, { headers, signal: AbortSignal.timeout(10000) });
      source = 'catalog';
      if (!r.ok) return json({ details: [], error: `Tripadvisor ${r.status}: ${(await r.text()).slice(0, 200)}${first ? ` (Umkreis ${first})` : ''}` }, 502);
      data = ((await r.json()) as Any).data ?? [];
    }
    const details = data.map(toDetails).filter(Boolean);
    await db.from('bock_tripadvisor_cache').upsert({ key, details, created_at: new Date().toISOString() });
    return json({ details, source, cached: false, fetchedAt: new Date().toISOString() });
  } catch (e) {
    return json({ details: [], error: `Tripadvisor nicht erreichbar (${(e as Error).message})` }, 502);
  }
});
