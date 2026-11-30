// Heute hab ich Bock auf!: geteilter Zwischenspeicher für OpenStreetMap (Overpass).
// Gleiche Abfrage (die App rundet den Standort auf ~100 m) wird 1 Tag gespeichert, dann antwortet die
// Funktion in unter einer Sekunde, statt dass jeder Nutzer Overpass erneut fragt.
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const CACHE_HOURS = Number(Deno.env.get('OSM_CACHE_HOURS') ?? 24);
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function sha(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  let body: { query?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Ungültige Anfrage' }, 400);
  }
  const query = String(body.query ?? '');
  // Nur die Abfragen der App: JSON-Ausgabe, begrenzte Länge.
  if (!query.startsWith('[out:json]') || query.length > 6000) return json({ error: 'Ungültige Abfrage' }, 400);
  const key = await sha(query);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const since = new Date(Date.now() - CACHE_HOURS * 36e5).toISOString();
  const { data: hit } = await db.from('bock_osm_cache').select('elements, created_at').eq('key', key).gte('created_at', since).maybeSingle();
  if (hit) return json({ elements: hit.elements, cached: true, fetchedAt: hit.created_at });

  const ctrl = new AbortController();
  try {
    const elements = await Promise.any(
      MIRRORS.map(async (url) => {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'HeuteHabIchBockAuf/1.0' },
          body: new URLSearchParams({ data: query }),
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(20_000)]),
        });
        if (!r.ok) throw new Error(`Overpass ${r.status}`);
        const j = (await r.json()) as { elements?: unknown[] };
        if (!Array.isArray(j.elements)) throw new Error('Overpass ohne Daten');
        return j.elements;
      }),
    );
    ctrl.abort();
    await db.from('bock_osm_cache').upsert({ key, elements, created_at: new Date().toISOString() });
    return json({ elements, cached: false, fetchedAt: new Date().toISOString() });
  } catch {
    return json({ error: 'OpenStreetMap gerade nicht erreichbar' }, 502);
  }
});
