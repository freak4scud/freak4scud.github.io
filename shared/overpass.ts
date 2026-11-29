import type { Place } from './types';
import { categorizeOsm } from './categories';
import { dietFeatures, type Intent } from './intents';

/**
 * OpenStreetMap / Overpass logic shared by the Netlify function and the browser.
 * The browser uses it as a fallback when the server could not reach Overpass in time
 * (Netlify functions stop after 10 s, public Overpass servers are often slower).
 */
export const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

export function buildOverpassQuery(intent: Intent, lat: number, lon: number, radiusM: number, timeoutS = 25): string {
  const around = `(around:${Math.round(radiusM)},${lat.toFixed(6)},${lon.toFixed(6)})`;
  // Step 1: collect every named shop / food & drink venue in the radius once (cheap, uses the spatial index).
  // Step 2: apply the search filters only to that small set. Much faster than running each
  // (regex) filter separately over the whole area, and keeps out e.g. streets named "Irish Lane".
  const venues = ['amenity', 'shop', 'craft'].map((k) => `  nwr${around}["${k}"]["name"];`).join('\n');
  const lines = intent.osmFilters.map((f) => `  nwr.v${f};`).join('\n');
  return `[out:json][timeout:${timeoutS}];\n(\n${venues}\n)->.v;\n(\n${lines}\n);\nout center tags 150;`;
}

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const RELEVANT = /^(amenity|shop|craft)$/;

export function mapOsmElements(elements: OsmElement[], intent: Intent): Place[] {
  const out: Place[] = [];
  for (const el of elements) {
    const t = el.tags ?? {};
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (lat == null || lon == null || !t.name) continue;
    if (!Object.keys(t).some((k) => RELEVANT.test(k))) continue;
    const { category, kind } = categorizeOsm(t);
    const reasons = intent.confirm(t);
    const street = [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' ');
    const city = [t['addr:postcode'], t['addr:city']].filter(Boolean).join(' ');
    const features = dietFeatures(t);
    if (t['wheelchair'] === 'yes') features.push('rollstuhlgerecht');
    if (t['outdoor_seating'] === 'yes') features.push('draußen sitzen');
    const photos = t.image && /^https?:\/\//.test(t.image) ? [{ url: t.image, source: 'osm' as const, attribution: 'OpenStreetMap' }] : [];
    out.push({
      key: `osm:${el.type}/${el.id}`,
      name: t.name,
      category,
      kind,
      lat,
      lon,
      address: [street, city].filter(Boolean).join(', ') || undefined,
      phone: t.phone ?? t['contact:phone'],
      website: t.website ?? t['contact:website'],
      openingHours: t.opening_hours ? { osm: t.opening_hours } : undefined,
      ratings: [],
      totalReviews: 0,
      photos,
      reviews: [],
      match: { level: reasons.length ? 'confirmed' : 'likely', reasons: reasons.length ? reasons : [intent.hint?.(t) ?? `${kind ?? 'Ort'} – führt das üblicherweise`] },
      features,
      sourceIds: { osm: `${el.type}/${el.id}` },
    });
  }
  return out;
}

/** Asks several Overpass mirrors at once and returns the first good answer. */
export async function queryOverpass(
  query: string,
  opts: { endpoints?: string[]; timeoutMs: number; fetchImpl?: typeof fetch; headers?: Record<string, string>; signal?: AbortSignal },
): Promise<OsmElement[]> {
  const f = opts.fetchImpl ?? fetch;
  const endpoints = opts.endpoints?.length ? opts.endpoints : OVERPASS_MIRRORS;
  const body = 'data=' + encodeURIComponent(query);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs);
  opts.signal?.addEventListener('abort', () => ctrl.abort());
  try {
    const json = await Promise.any(
      endpoints.map(async (endpoint) => {
        const res = await f(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...opts.headers },
          body,
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error(`Overpass ${res.status}`);
        const j = (await res.json()) as { elements?: OsmElement[]; remark?: string };
        if (!j.elements) throw new Error(`Overpass: ${j.remark ?? 'keine Daten'}`);
        return j.elements;
      }),
    ).catch((e: any) => {
      const msgs: string[] = e?.errors?.map((x: any) => (x?.name === 'AbortError' ? 'Zeitüberschreitung' : String(x?.message ?? x))) ?? [String(e)];
      throw new Error(`OpenStreetMap gerade nicht erreichbar (${[...new Set(msgs)].join(', ')})`);
    });
    return json;
  } finally {
    clearTimeout(timer);
    ctrl.abort(); // cancel the slower mirrors
  }
}
