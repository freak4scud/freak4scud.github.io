// Heute hab ich Bock auf!: Tripadvisor-Bewertungen für die statische App.
// Der Schlüssel liegt nur hier als Secret TRIPADVISOR_API_KEY, nie in der App.
// Tripadvisor prüft die erlaubte Domain über den Referer, deshalb senden wir TRIPADVISOR_REFERER mit.
// Kosten-Bremsen: Plan „Discover“: 1.000 Einträge gratis, danach 0,015 $ je Eintrag. Eine Suche = 1 + bis zu MAX_DETAILS Abfragen,
// Ergebnis 7 Tage im Zwischenspeicher (bock_tripadvisor_cache), Tageslimit an Suchen.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const API = 'https://api.content.tripadvisor.com/api/v1';
const CACHE_DAYS = 7;
const MAX_DETAILS = Number(Deno.env.get('TRIPADVISOR_MAX_DETAILS') ?? 8);
const DAILY_SEARCHES = Number(Deno.env.get('TRIPADVISOR_DAILY_SEARCHES') ?? 3);
const REFERER = (Deno.env.get('TRIPADVISOR_REFERER') ?? 'https://freak4scud.github.io') + '/';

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
  const radiusKm = Math.max(0.1, Math.min(Number(body.radiusM ?? 2000) / 1000, 25));
  if (!q || !Number.isFinite(lat) || !Number.isFinite(lon)) return json({ error: 'q, lat und lon fehlen' }, 400);

  const key = `${q.toLowerCase()}|${lat.toFixed(2)}|${lon.toFixed(2)}|${radiusKm.toFixed(1)}`;
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const since = new Date(Date.now() - CACHE_DAYS * 864e5).toISOString();
  const { data: hit } = await db.from('bock_tripadvisor_cache').select('details, created_at').eq('key', key).gte('created_at', since).maybeSingle();
  if (hit) return json({ details: hit.details, cached: true, fetchedAt: hit.created_at });

  const token = Deno.env.get('TRIPADVISOR_API_KEY');
  if (!token) return json({ details: [], skipped: 'Tripadvisor-Schlüssel fehlt (Secret TRIPADVISOR_API_KEY)' });

  const dayAgo = new Date(Date.now() - 864e5).toISOString();
  const { count } = await db.from('bock_tripadvisor_cache').select('key', { count: 'exact', head: true }).gte('created_at', dayAgo);
  if ((count ?? 0) >= DAILY_SEARCHES) return json({ details: [], skipped: 'Tageslimit für Tripadvisor-Abfragen erreicht' });

  const headers = { accept: 'application/json', referer: REFERER };
  const p = new URLSearchParams({ key: token, latLong: `${lat},${lon}`, radius: radiusKm.toFixed(1), radiusUnit: 'km', language: 'de', searchQuery: q });
  try {
    let r = await fetch(`${API}/location/search?${p}`, { headers, signal: AbortSignal.timeout(8000) });
    if (!r.ok) {
      p.delete('searchQuery');
      r = await fetch(`${API}/location/nearby_search?${p}`, { headers, signal: AbortSignal.timeout(8000) });
    }
    if (!r.ok) return json({ details: [], error: `Tripadvisor ${r.status}: ${(await r.text()).slice(0, 200)}` }, 502);
    const list = ((await r.json()) as { data?: { location_id: string }[] }).data ?? [];
    const details = (
      await Promise.all(
        list.slice(0, MAX_DETAILS).map(async (l) => {
          const d = await fetch(`${API}/location/${encodeURIComponent(l.location_id)}/details?key=${encodeURIComponent(token)}&language=de&currency=EUR`, {
            headers,
            signal: AbortSignal.timeout(8000),
          }).catch(() => null);
          return d?.ok ? await d.json() : null;
        }),
      )
    ).filter(Boolean);
    await db.from('bock_tripadvisor_cache').upsert({ key, details, created_at: new Date().toISOString() });
    return json({ details, cached: false, fetchedAt: new Date().toISOString() });
  } catch (e) {
    return json({ details: [], error: `Tripadvisor nicht erreichbar (${(e as Error).message})` }, 502);
  }
});
