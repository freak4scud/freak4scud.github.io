import type { SearchResponse } from '../../shared/types';
import { resolveIntent } from '../../shared/intents';
import { buildOverpassQuery, mapOsmElements, queryOverpass, type OsmElement } from '../../shared/overpass';
import { finalize, mergeAll } from '../../shared/rank';
import { apiUrl } from './platform';

const LATER = 'Versuche es später nochmal.';
export const OSM_DOWN = `OpenStreetMap ist gerade überlastet oder nicht erreichbar, deshalb fehlen Orte. ${LATER}`;

/** Recent results stay in memory for 10 minutes, so going back to a search is instant. */
const memo = new Map<string, { at: number; res: SearchResponse }>();
const MEMO_MS = 10 * 60_000;

/** Static hosting without server functions (e.g. GitHub Pages): only OpenStreetMap, asked from the browser. */
const STATIC = import.meta.env.VITE_STATIC === '1';

export async function searchPlaces(q: string, lat: number, lon: number, radius: number, refresh = false): Promise<SearchResponse> {
  const memoKey = `${q.toLowerCase()}|${lat.toFixed(3)}|${lon.toFixed(3)}|${radius}`;
  const hit = memo.get(memoKey);
  if (!refresh && hit && Date.now() - hit.at < MEMO_MS) return hit.res;

  const intent = resolveIntent(q);
  if (STATIC) {
    let elements: OsmElement[];
    try {
      elements = await queryOverpass(buildOverpassQuery(intent, lat, lon, radius, 25), { timeoutMs: 30_000 });
    } catch {
      throw new Error(OSM_DOWN.replace(', deshalb fehlen Orte', ''));
    }
    const osmPlaces = mapOsmElements(elements, intent);
    const res: SearchResponse = {
      query: q,
      intent: { id: intent.id, label: intent.label, kind: intent.kind },
      center: { lat, lon },
      radiusM: radius,
      fetchedAt: new Date().toISOString(),
      cached: false,
      sources: [{ id: 'osm', ok: true, count: osmPlaces.length }],
      places: finalize(osmPlaces, lat, lon, radius).slice(0, 120),
    };
    memo.set(memoKey, { at: Date.now(), res });
    return res;
  }
  // The server gives Overpass only ~8 s (Netlify limit). If it has not answered after 3 s, the browser
  // starts asking Overpass itself in parallel (no time limit) and we use whichever OSM answer arrives.
  const browserCtrl = new AbortController();
  let browserOsm: Promise<OsmElement[]> | null = null;
  const startBrowser = () =>
    (browserOsm ??= queryOverpass(buildOverpassQuery(intent, lat, lon, radius, 25), { timeoutMs: 30_000, signal: browserCtrl.signal }));
  const hedge = setTimeout(() => startBrowser().catch(() => {}), 3000);

  let res: SearchResponse;
  try {
    res = await fetchServer(q, lat, lon, radius, refresh);
  } catch (serverError) {
    // Server down or too slow: try OpenStreetMap directly before giving up.
    clearTimeout(hedge);
    try {
      const osmPlaces = mapOsmElements(await startBrowser(), intent);
      res = {
        query: q,
        intent: { id: intent.id, label: intent.label, kind: intent.kind },
        center: { lat, lon },
        radiusM: radius,
        fetchedAt: new Date().toISOString(),
        cached: false,
        sources: [{ id: 'osm', ok: true, count: osmPlaces.length }],
        places: finalize(osmPlaces, lat, lon, radius).slice(0, 120),
        notice: `Bewertungen und Fotos fehlen gerade, weil unser Suchdienst gestört ist. ${LATER}`,
      };
      memo.set(memoKey, { at: Date.now(), res });
      return res;
    } catch {
      throw serverError;
    }
  }
  clearTimeout(hedge);

  const osm = res.sources?.find((s) => s.id === 'osm');
  if (osm && !osm.ok && !osm.skipped) {
    try {
      const osmPlaces = mapOsmElements(await startBrowser(), intent);
      const places = finalize(mergeAll([osmPlaces, res.places]), lat, lon, radius).slice(0, 120);
      const sources = res.sources.map((s) => (s.id === 'osm' ? { id: s.id, ok: true, count: osmPlaces.length } : s));
      res = { ...res, places, sources };
    } catch (e) {
      console.warn('browser OSM fallback failed', e);
      return { ...res, notice: OSM_DOWN }; // not memoised, so "Neu versuchen" really asks again
    }
  } else {
    browserCtrl.abort(); // server already had the OSM data
  }
  memo.set(memoKey, { at: Date.now(), res });
  return res;
}

async function fetchServer(q: string, lat: number, lon: number, radius: number, refresh: boolean): Promise<SearchResponse> {
  const p = new URLSearchParams({ q, lat: lat.toFixed(5), lon: lon.toFixed(5), radius: String(radius) });
  if (refresh) p.set('refresh', '1');
  let r: Response;
  try {
    r = await fetch(apiUrl(`/api/search?${p}`));
  } catch {
    throw new Error(
      typeof navigator !== 'undefined' && navigator.onLine === false
        ? `Keine Internetverbindung. Prüfe dein Netz und ${LATER.toLowerCase()}`
        : `Der Suchdienst ist gerade nicht erreichbar. ${LATER}`,
    );
  }
  const body = await r.json().catch(() => null);
  if (r.status === 400 && body?.error) throw new Error(body.error);
  if (!r.ok || !body || !Array.isArray(body.places)) throw new Error(`Der Suchdienst hat gerade eine Störung. ${LATER}`);
  const res = body as SearchResponse;
  for (const pl of res.places) for (const ph of pl.photos ?? []) ph.url = apiUrl(ph.url);
  return res;
}

export interface SourceInfo {
  id: string;
  label: string;
  note: string;
  active: boolean;
  reason?: string;
}

export async function fetchSources(): Promise<{ sources: SourceInfo[]; refresh: string }> {
  if (STATIC)
    return {
      sources: [{ id: 'osm', label: 'OpenStreetMap', note: 'Kostenlos, offene Daten (ODbL). Orte, Öffnungszeiten, Ernährungsmerkmale. Keine Bewertungen.', active: true }],
      refresh: '',
    };
  const r = await fetch(apiUrl('/api/sources'));
  if (!r.ok) throw new Error('Datenquellen nicht erreichbar');
  return r.json();
}

/** Address → coordinates via OpenStreetMap Nominatim (for when GPS is not allowed). */
export async function geocode(text: string): Promise<{ lat: number; lon: number; label: string } | null> {
  const p = new URLSearchParams({ q: text, format: 'json', limit: '1', 'accept-language': 'de' });
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${p}`);
  if (!r.ok) return null;
  const [hit] = (await r.json()) as { lat: string; lon: string; display_name: string }[];
  return hit ? { lat: Number(hit.lat), lon: Number(hit.lon), label: hit.display_name.split(',').slice(0, 2).join(',') } : null;
}
