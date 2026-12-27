import type { SearchResponse } from '../../shared/types';
import { resolveIntent } from '../../shared/intents';
import { buildOverpassQuery, mapOsmElements, queryOverpass, type OsmElement } from '../../shared/overpass';
import { finalize, mergeAll } from '../../shared/rank';
import { apiUrl } from './platform';
import { HAS_GOOGLE, HAS_GOOGLE_RATINGS, searchGoogle } from './google';
import { cacheGet, cachePut } from './cache';
import { ApifySkipped, HAS_APIFY, searchApify } from './apify';
import { HAS_FOURSQUARE, searchFoursquare } from './foursquare';
import { HAS_TRIPADVISOR, searchTripadvisor } from './tripadvisor';
import { offChainCounts } from './openfoodfacts';
import { enrichWithOff } from '../../shared/openfoodfacts';
import type { Place, SourceStatus } from '../../shared/types';

const LATER = 'Versuche es später nochmal.';
export const OSM_DOWN = `OpenStreetMap ist gerade überlastet oder nicht erreichbar, deshalb fehlen Orte. ${LATER}`;

/** Recent results stay in memory for 10 minutes, so going back to a search is instant. */
const memo = new Map<string, { at: number; res: SearchResponse }>();
const MEMO_MS = 10 * 60_000;

/** Static hosting without server functions (e.g. GitHub Pages): only OpenStreetMap, asked from the browser. */
const STATIC = import.meta.env.VITE_STATIC === '1';

/**
 * Meta-Suche: alle Quellen werden gleichzeitig gefragt. Das erste Ergebnis kommt, sobald die schnellen
 * Quellen da sind; Google Maps über Apify braucht 10–30 s und wird per onUpdate nachgereicht.
 */
export async function searchPlaces(
  q: string,
  lat: number,
  lon: number,
  radius: number,
  refresh = false,
  onUpdate?: (res: SearchResponse) => void,
): Promise<SearchResponse> {
  const memoKey = `${q.toLowerCase()}|${lat.toFixed(3)}|${lon.toFixed(3)}|${radius}`;
  const hit = memo.get(memoKey);
  if (!refresh && hit && Date.now() - hit.at < MEMO_MS) return hit.res;

  const intent = resolveIntent(q);
  if (STATIC) {
    // Zwischenspeicher auf dem Gerät: gleiche Suche in derselben Gegend 1 Tag lang ohne Netz.
    const local = refresh ? null : cacheGet<SearchResponse>(`res|${memoKey}`, BASE_TTL_MS);
    if (local) return { ...local, cached: true };
    return searchStatic(q, intent, lat, lon, radius, memoKey, onUpdate);
  }
  const apify = HAS_APIFY ? searchApify(intent, q, lat, lon, radius) : null;
  apify?.catch(() => {});

  let res: SearchResponse;
  try {
    res = await searchFast(q, lat, lon, radius, refresh);
  } catch (e) {
    // Alle schnellen Quellen gestört: dann eben nur Google Maps über Apify.
    const places = apify ? await apify.catch(() => null) : null;
    if (!places?.length) throw e;
    res = {
      query: q,
      intent: { id: intent.id, label: intent.label, kind: intent.kind },
      center: { lat, lon },
      radiusM: radius,
      fetchedAt: new Date().toISOString(),
      cached: false,
      sources: [{ id: 'apify', ok: true, count: places.length }],
      places: finalize(places, lat, lon, radius).slice(0, 120),
      notice: (e as Error).message,
    };
    return res;
  }
  if (!apify) return res;

  const base = res;
  const withApify = (status: SourceStatus, places?: Place[]): SearchResponse => ({
    ...base,
    sources: [...base.sources.filter((s) => s.id !== 'apify'), status],
    places: places ? finalize(mergeAll([base.places, places]), lat, lon, radius).slice(0, 120) : base.places,
  });
  apify.then(
    (places) => {
      const r2 = withApify({ id: 'apify', ok: true, count: places.length }, places);
      memo.set(memoKey, { at: Date.now(), res: r2 });
      onUpdate?.(r2);
    },
    (err) => onUpdate?.(withApify(err instanceof ApifySkipped ? { id: 'apify', ok: false, count: 0, skipped: err.message } : { id: 'apify', ok: false, count: 0, error: 'nicht erreichbar' })),
  );
  return withApify({ id: 'apify', ok: false, count: 0, skipped: 'lädt noch …' });
}

const BASE_TTL_MS = 24 * 3600_000;
const GOOGLE_TTL_MS = 7 * 24 * 3600_000;
const SUPA_URL: string = import.meta.env.VITE_SUPABASE_URL ?? '';
const SUPA_ANON: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';

/** Ergebnisse ohne Störungshinweis kommen in den Speicher (Arbeitsspeicher 10 min, Gerät 1 Tag). */
function remember(memoKey: string, r: SearchResponse) {
  if (r.notice) return;
  memo.set(memoKey, { at: Date.now(), res: r });
  cachePut(`res|${memoKey}`, r);
}

const googleKey = (q: string, lat: number, lon: number, radius: number) => `${q.toLowerCase()}|${lat.toFixed(2)}|${lon.toFixed(2)}|${radius}`;

/**
 * OpenStreetMap über den geteilten Zwischenspeicher bock-osm (1 Tag, für alle Nutzer). Der Standort wird
 * auf ~100 m gerundet, damit Nachbarn dieselbe Abfrage teilen. Ist die Funktion gestört, fragt der Browser
 * Overpass direkt.
 */
async function osmCached(intent: ReturnType<typeof resolveIntent>, lat: number, lon: number, radius: number): Promise<OsmElement[]> {
  return queryOsmCached(buildOverpassQuery(intent, Number(lat.toFixed(3)), Number(lon.toFixed(3)), radius, 25));
}

/** Eine Overpass-Abfrage der App über den geteilten Zwischenspeicher, notfalls direkt. */
export async function queryOsmCached(query: string): Promise<OsmElement[]> {
  if (SUPA_URL && SUPA_ANON) {
    try {
      const r = await fetch(`${SUPA_URL}/functions/v1/bock-osm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPA_ANON, Authorization: `Bearer ${SUPA_ANON}` },
        body: JSON.stringify({ query }),
        signal: AbortSignal.timeout(25_000),
      });
      const body = (await r.json().catch(() => null)) as { elements?: OsmElement[] } | null;
      if (r.ok && Array.isArray(body?.elements)) return body.elements;
    } catch {
      /* direkt weiter */
    }
  }
  return queryOverpass(query, { timeoutMs: 15_000 });
}

/** Ob für dieses Ergebnis Google-Bewertungen nachgeladen werden können (und noch nicht da sind). */
export const CAN_ADD_GOOGLE = HAS_GOOGLE_RATINGS || HAS_APIFY;
export const hasGoogle = (res: SearchResponse) => res.sources.some((s) => (s.id === 'google' || s.id === 'apify') && s.ok);

/**
 * Google-Bewertungen auf Knopfdruck: über bock-google (geteilter Zwischenspeicher 7 Tage, Monatsdeckel),
 * ohne Google-Schlüssel über Apify. Das Ergebnis wird auf dem Gerät 7 Tage gemerkt.
 */
export async function addGoogleRatings(res: SearchResponse): Promise<SearchResponse> {
  const intent = resolveIntent(res.query);
  const { lat, lon } = res.center;
  const id: SrcId = HAS_GOOGLE_RATINGS ? 'google' : 'apify';
  let status: SourceStatus;
  let extra: Place[] = [];
  try {
    extra = HAS_GOOGLE_RATINGS ? await searchGoogle(intent, lat, lon, res.radiusM) : await searchApify(intent, res.query, lat, lon, res.radiusM);
    status = { id, ok: true, count: extra.length };
    cachePut(`g|${googleKey(res.query, lat, lon, res.radiusM)}`, { id, places: extra });
  } catch (e) {
    status = e instanceof ApifySkipped ? { id, ok: false, count: 0, skipped: e.message } : { id, ok: false, count: 0, error: 'nicht erreichbar' };
  }
  const out: SearchResponse = {
    ...res,
    sources: [...res.sources.filter((s) => s.id !== 'google' && s.id !== 'apify'), status],
    places: extra.length ? finalize(mergeAll([extra, res.places]), lat, lon, res.radiusM).slice(0, 120) : res.places,
  };
  if (status.ok) {
    const memoKey = `${res.query.toLowerCase()}|${lat.toFixed(3)}|${lon.toFixed(3)}|${res.radiusM}`;
    remember(memoKey, out);
  }
  return out;
}

type SrcId = 'osm' | 'google' | 'apify' | 'foursquare' | 'tripadvisor';

/**
 * Statische Seite: alle Quellen starten gleichzeitig, und die erste, die Orte liefert, wird sofort
 * angezeigt. Jede weitere Antwort wird per onUpdate dazugemischt. So bestimmt die schnellste Quelle
 * die Wartezeit, nicht die langsamste.
 */
function searchStatic(
  q: string,
  intent: ReturnType<typeof resolveIntent>,
  lat: number,
  lon: number,
  radius: number,
  memoKey: string,
  onUpdate?: (res: SearchResponse) => void,
): Promise<SearchResponse> {
  // Grundsuche nur mit kostenlosen Quellen. Google kommt erst auf Knopfdruck (addGoogleRatings).
  const jobs: [SrcId, Promise<Place[]>][] = [['osm', osmCached(intent, lat, lon, radius).then((els) => mapOsmElements(els, intent))]];
  if (HAS_FOURSQUARE) jobs.push(['foursquare', searchFoursquare(intent, q, lat, lon, radius)]);
  if (HAS_TRIPADVISOR) jobs.push(['tripadvisor', searchTripadvisor(intent, q, lat, lon, radius)]);
  // Google-Bewertungen, die auf diesem Gerät schon einmal geholt wurden, kosten nichts und kommen gleich mit.
  const gLocal = cacheGet<{ id: SrcId; places: Place[] }>(`g|${googleKey(q, lat, lon, radius)}`, GOOGLE_TTL_MS);
  if (gLocal) jobs.push([gLocal.id, Promise.resolve(gLocal.places)]);
  const fast = jobs.filter(([id]) => id !== 'apify').length;
  // Open Food Facts liefert keine Orte, sondern welche Ketten passende Produkte führen; wird nachträglich angewendet.
  let off: Map<string, number> | null = null;
  const offJob = offChainCounts(intent, q).catch(() => null);

  const done = new Map<SrcId, Place[] | Error>();
  const build = (): SearchResponse => {
    const sources: SourceStatus[] = jobs.map(([id]) => {
      const v = done.get(id);
      if (v === undefined) return { id, ok: false, count: 0, skipped: 'lädt noch …' };
      if (v instanceof ApifySkipped) return { id, ok: false, count: 0, skipped: v.message };
      if (v instanceof Error) return { id, ok: false, count: 0, error: 'nicht erreichbar' };
      return { id, ok: true, count: v.length };
    });
    const lists = jobs.map(([id]) => done.get(id)).filter((v): v is Place[] => Array.isArray(v));
    const osm = done.get('osm');
    const g = done.get('google');
    const notice =
      osm instanceof Error && done.size === jobs.length && !lists.some((l) => l.length)
        ? OSM_DOWN
        : osm instanceof Error
          ? 'OpenStreetMap antwortet gerade nicht, deshalb fehlen einige Orte.'
          : g instanceof Error
            ? `Google ist gerade nicht erreichbar, deshalb fehlen Bewertungen und Fotos. ${LATER}`
            : undefined;
    return {
      query: q,
      intent: { id: intent.id, label: intent.label, kind: intent.kind },
      center: { lat, lon },
      radiusM: radius,
      cached: false,
      fetchedAt: new Date().toISOString(),
      sources,
      places: enrichWithOff(finalize(mergeAll(lists), lat, lon, radius).slice(0, 120), off),
      notice,
    };
  };

  return new Promise((resolve, reject) => {
    let shown = false;
    offJob.then((c) => {
      off = c;
      if (shown && c?.size) onUpdate?.(build());
    });
    const settle = (id: SrcId, v: Place[] | Error) => {
      done.set(id, v);
      const all = done.size === jobs.length;
      const anyOk = [...done.values()].some((x) => Array.isArray(x));
      const anyPlaces = [...done.values()].some((x) => Array.isArray(x) && x.length > 0);
      const fastDone = jobs.filter(([j]) => j !== 'apify' && done.has(j)).length === fast;
      if (!shown) {
        // Sofort zeigen, sobald es Orte gibt, oder wenn die schnellen Quellen fertig sind (auch ohne Treffer).
        if (anyPlaces || (fastDone && anyOk) || all) {
          if (!anyOk) return reject(new Error(HAS_FOURSQUARE || HAS_TRIPADVISOR ? `Die Suchdienste sind gerade nicht erreichbar. ${LATER}` : OSM_DOWN.replace(', deshalb fehlen Orte', '')));
          shown = true;
          const r = build();
          if (all) remember(memoKey, r);
          resolve(r);
        }
        return;
      }
      const r = build();
      if (all) remember(memoKey, r);
      onUpdate?.(r);
    };
    for (const [id, p] of jobs) p.then((v) => settle(id, v), (e) => settle(id, e instanceof Error ? e : new Error(String(e))));
  });
}

async function searchFast(q: string, lat: number, lon: number, radius: number, refresh: boolean): Promise<SearchResponse> {
  const memoKey = `${q.toLowerCase()}|${lat.toFixed(3)}|${lon.toFixed(3)}|${radius}`;
  const hit = memo.get(memoKey);
  if (!refresh && hit && Date.now() - hit.at < MEMO_MS) return hit.res;

  const intent = resolveIntent(q);
  // Google is asked from the browser at the same time as everything else (only with a browser key).
  const google: Promise<Place[]> | null = HAS_GOOGLE ? searchGoogle(intent, lat, lon, radius) : null;
  google?.catch(() => {});
  const base = {
    query: q,
    intent: { id: intent.id, label: intent.label, kind: intent.kind },
    center: { lat, lon },
    radiusM: radius,
    cached: false,
  };

  if (STATIC) {
    const [osmR, googleR] = await Promise.allSettled([
      queryOverpass(buildOverpassQuery(intent, lat, lon, radius, 25), { timeoutMs: 30_000 }).then((els) => mapOsmElements(els, intent)),
      google ?? Promise.resolve(null),
    ]);
    const osmPlaces = osmR.status === 'fulfilled' ? osmR.value : null;
    const googlePlaces = googleR.status === 'fulfilled' ? googleR.value : null;
    if (!osmPlaces && !googlePlaces) {
      throw new Error(HAS_GOOGLE ? `Die Suchdienste sind gerade nicht erreichbar. ${LATER}` : OSM_DOWN.replace(', deshalb fehlen Orte', ''));
    }
    const sources: SourceStatus[] = [{ id: 'osm', ok: !!osmPlaces, count: osmPlaces?.length ?? 0, error: osmPlaces ? undefined : 'nicht erreichbar' }];
    if (HAS_GOOGLE) sources.push({ id: 'google', ok: !!googlePlaces, count: googlePlaces?.length ?? 0, error: googlePlaces ? undefined : 'nicht erreichbar' });
    const notice = !osmPlaces ? OSM_DOWN : HAS_GOOGLE && !googlePlaces ? `Google ist gerade nicht erreichbar, deshalb fehlen Bewertungen und Fotos. ${LATER}` : undefined;
    const res: SearchResponse = {
      ...base,
      fetchedAt: new Date().toISOString(),
      sources,
      places: finalize(mergeAll([googlePlaces ?? [], osmPlaces ?? []]), lat, lon, radius).slice(0, 120),
      notice,
    };
    if (!notice) memo.set(memoKey, { at: Date.now(), res });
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
        ...base,
        fetchedAt: new Date().toISOString(),
        sources: [{ id: 'osm', ok: true, count: osmPlaces.length }],
        places: finalize(osmPlaces, lat, lon, radius).slice(0, 120),
        notice: `Einige Bewertungen und Fotos fehlen gerade, weil unser Suchdienst gestört ist. ${LATER}`,
      };
      if (google) res = await addGoogle(res, google, lat, lon, radius);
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
  if (google) res = await addGoogle(res, google, lat, lon, radius);
  memo.set(memoKey, { at: Date.now(), res });
  return res;
}

/** Merges the browser's Google results into a server answer. */
async function addGoogle(res: SearchResponse, google: Promise<Place[]>, lat: number, lon: number, radius: number): Promise<SearchResponse> {
  const others = res.sources.filter((s) => s.id !== 'google');
  try {
    const g = await google;
    return { ...res, places: finalize(mergeAll([g, res.places]), lat, lon, radius).slice(0, 120), sources: [...others, { id: 'google', ok: true, count: g.length }] };
  } catch {
    return { ...res, sources: [...others, { id: 'google', ok: false, count: 0, error: 'nicht erreichbar' }] };
  }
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

const GOOGLE_SOURCE: SourceInfo = {
  id: 'google',
  label: 'Google Maps',
  note: 'Bewertungen und Rezensionen auf Knopfdruck. Gleiche Suchen kommen 7 Tage aus dem Zwischenspeicher; ein Monatsdeckel hält die Kosten im Freikontingent.',
  active: HAS_GOOGLE,
  reason: HAS_GOOGLE ? undefined : 'Noch kein Google-Schlüssel hinterlegt',
};

const APIFY_SOURCE: SourceInfo = {
  id: 'apify',
  label: 'Google Maps über Apify',
  note: 'Ersatz für Google-Bewertungen, wenn kein Google-Schlüssel da ist. Auf Knopfdruck, braucht 10–30 Sekunden; Ergebnisse werden 7 Tage zwischengespeichert.',
  active: HAS_APIFY && !HAS_GOOGLE,
};

const FOURSQUARE_SOURCE: SourceInfo = {
  id: 'foursquare',
  label: 'Foursquare',
  note: 'Bewertungen (0–10, umgerechnet), Tipps und Fotos. Abgefragt über unseren Server, Ergebnisse 7 Tage zwischengespeichert.',
  active: HAS_FOURSQUARE,
};

const TRIPADVISOR_SOURCE: SourceInfo = {
  id: 'tripadvisor',
  label: 'Tripadvisor',
  note: 'Bewertungen und Anzahl der Rezensionen. Abgefragt über unseren Server, 7 Tage zwischengespeichert, höchstens 3 neue Suchen pro Tag, damit es im Gratis-Kontingent bleibt.',
  active: HAS_TRIPADVISOR,
};

const OFF_SOURCE: SourceInfo = {
  id: 'openfoodfacts',
  label: 'Open Food Facts',
  note: 'Offene Produktdatenbank: zeigt bei Supermärkten, ob die Kette passende Produkte führt (z. B. glutenfrei, vegan, Guinness).',
  active: true,
};

export async function fetchSources(): Promise<{ sources: SourceInfo[]; refresh: string }> {
  if (STATIC)
    return {
      sources: [
        { id: 'osm', label: 'OpenStreetMap', note: 'Kostenlos, offene Daten (ODbL). Orte, Öffnungszeiten, Ernährungsmerkmale. Keine Bewertungen.', active: true },
        GOOGLE_SOURCE,
        FOURSQUARE_SOURCE,
        TRIPADVISOR_SOURCE,
        APIFY_SOURCE,
        OFF_SOURCE,
      ],
      refresh: '',
    };
  const r = await fetch(apiUrl('/api/sources'));
  if (!r.ok) throw new Error('Datenquellen nicht erreichbar');
  const body = (await r.json()) as { sources: SourceInfo[]; refresh: string };
  if (HAS_GOOGLE) body.sources = [GOOGLE_SOURCE, ...body.sources.filter((x) => x.id !== 'google')];
  body.sources.push(APIFY_SOURCE);
  return body;
}

/** Address → coordinates via OpenStreetMap Nominatim (for when GPS is not allowed). */
export async function geocode(text: string): Promise<{ lat: number; lon: number; label: string } | null> {
  const p = new URLSearchParams({ q: text, format: 'json', limit: '1', 'accept-language': 'de' });
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${p}`);
  if (!r.ok) return null;
  const [hit] = (await r.json()) as { lat: string; lon: string; display_name: string }[];
  return hit ? { lat: Number(hit.lat), lon: Number(hit.lon), label: hit.display_name.split(',').slice(0, 2).join(',') } : null;
}
