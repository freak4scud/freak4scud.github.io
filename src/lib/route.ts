import type { Place, RoutePoint, SearchResponse } from '../../shared/types';
import { resolveIntent } from '../../shared/intents';
import { mapOsmElements, type OsmElement } from '../../shared/overpass';
import { mergeAll } from '../../shared/rank';
import { enrichWithOff } from '../../shared/openfoodfacts';
import {
  PER_QUERY_LIMIT, buildCorridorQuery, finalizeRoute, locateOnLine, pickCandidates, planCorridor, simplifyLine, splitLine, type Candidate, type LatLon,
} from '../../shared/route';
import { OSM_DOWN, queryOsmCached } from './api';
import { cacheGet, cachePut } from './cache';
import { motorways, type OsrmStep } from '../../shared/alerts';
import { offChainCounts } from './openfoodfacts';

/**
 * Kostenlose OSRM-Server auf OpenStreetMap-Basis (FOSSGIS, dann das OSRM-Projekt). Beide sind für sparsame
 * Nutzung gedacht: je Suche eine Route und eine Fahrzeit-Tabelle, nacheinander und auf dem Gerät gemerkt.
 */
const ROUTERS = ['https://routing.openstreetmap.de/routed-car', 'https://router.project-osrm.org'];
const DAY_MS = 24 * 3600_000;

class NoRoute extends Error {}

/** Die Routendienste erlauben eine Anfrage pro Sekunde; schnellere werden dort lange aufgehalten. */
const GAP_MS = 1100;
let nextAt = 0;
async function waitTurn() {
  const at = Math.max(Date.now(), nextAt);
  nextAt = at + GAP_MS;
  if (at > Date.now()) await new Promise((r) => setTimeout(r, at - Date.now()));
}

async function osrm<T>(path: string): Promise<T> {
  for (const base of ROUTERS) {
    await waitTurn();
    try {
      const r = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(12_000) });
      const j = (await r.json().catch(() => null)) as (T & { code?: string }) | null;
      if (j?.code === 'NoRoute' || j?.code === 'NoSegment') throw new NoRoute();
      if (r.ok && j?.code === 'Ok') return j;
    } catch (e) {
      if (e instanceof NoRoute) throw e;
      /* nächster Server */
    }
  }
  throw new Error('Der Routendienst ist gerade nicht erreichbar. Versuche es später nochmal.');
}

const coord = (p: { lat: number; lon: number }) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`;

type Drive = { line: LatLon[]; distanceM: number; durationS: number; roads: string[] };

async function fetchRoute(from: RoutePoint, to: RoutePoint): Promise<Drive> {
  const key = `route2|${coord(from)};${coord(to)}`;
  const hit = cacheGet<Drive>(key, 7 * DAY_MS);
  if (hit) return hit;
  const j = await osrm<{ routes: { distance: number; duration: number; geometry: { coordinates: [number, number][] }; legs: { steps: OsrmStep[] }[] }[] }>(
    `/route/v1/driving/${coord(from)};${coord(to)}?overview=full&geometries=geojson&steps=true`,
  ).catch((e) => {
    throw e instanceof NoRoute ? new Error('Zwischen Start und Ziel wurde keine Strecke für das Auto gefunden.') : e;
  });
  const r = j.routes[0];
  // Der volle Verlauf hat bei langen Strecken tausende Punkte, „simplified“ vom Server weicht kilometerweit ab.
  const line = simplifyLine(r.geometry.coordinates.map(([lon, lat]): LatLon => [lat, lon]), 50);
  const drive: Drive = { line, distanceM: r.distance, durationS: r.duration, roads: motorways(r.legs.flatMap((l) => l.steps)) };
  cachePut(key, drive);
  return drive;
}

/**
 * Fahrzeiten Start → jeder Ort und jeder Ort → Ziel, aus einer einzigen Tabelle: nach zwei schnellen Anfragen
 * hält der Routendienst jede weitere etwa 9 Sekunden auf, zwei schmale Tabellen wären also viel langsamer.
 */
async function fetchTimes(from: RoutePoint, to: RoutePoint, places: { lat: number; lon: number }[]) {
  const last = places.length + 1;
  const { durations } = await osrm<{ durations: (number | null)[][] }>(`/table/v1/driving/${[from, ...places, to].map(coord).join(';')}?annotations=duration`);
  const direct = durations[0][last];
  if (direct == null) throw new NoRoute();
  return { direct, fromStart: durations[0].slice(1, last), toEnd: durations.slice(1, last).map((r) => r[last]) };
}

/**
 * Führt die Abfragen mit höchstens zwei gleichzeitig aus. Schlägt eine fehl, werden keine weiteren gestellt:
 * Overpass ist dann überlastet und sperrt Adressen, die trotzdem weiterfragen.
 */
async function inPairs(queries: string[], onDone: () => void): Promise<(OsmElement[] | null)[]> {
  const out: (OsmElement[] | null)[] = queries.map(() => null);
  let next = 0;
  let stop = false;
  const worker = async () => {
    while (!stop && next < queries.length) {
      const i = next++;
      out[i] = await queryOsmCached(queries[i]).catch(() => null);
      if (!out[i]) stop = true;
      onDone();
    }
  };
  await Promise.all([worker(), worker()]);
  return out;
}

/**
 * Suche entlang der Fahrstrecke: Route berechnen, Orte in einem Streifen um die Strecke holen und für jeden
 * den echten Umweg (zusätzliche Fahrzeit gegenüber der schnellsten Route) bestimmen. Nur kostenlose Quellen.
 */
export async function searchAlongRoute(
  q: string,
  from: RoutePoint,
  to: RoutePoint,
  maxDetourMin: number,
  opts: { refresh?: boolean; onProgress?: (text: string) => void } = {},
): Promise<SearchResponse> {
  const key = `along2|${q.toLowerCase()}|${coord(from)}|${coord(to)}|${maxDetourMin}`;
  const hit = opts.refresh ? null : cacheGet<SearchResponse>(key, DAY_MS);
  if (hit) return { ...hit, route: hit.route && { ...hit.route, from, to }, cached: true };

  const intent = resolveIntent(q);
  opts.onProgress?.('Route wird berechnet …');
  const drive = await fetchRoute(from, to);

  const { widthM, queries: n } = planCorridor(drive.distanceM, maxDetourMin);
  const queries = splitLine(drive.line, n).map((part) => buildCorridorQuery(intent, part, widthM));
  let done = 0;
  const progress = () => opts.onProgress?.(n > 1 ? `Orte entlang der Strecke: Abschnitt ${Math.min(done + 1, n)} von ${n} …` : 'Orte entlang der Strecke werden gesucht …');
  progress();
  const offJob = offChainCounts(intent, q).catch(() => null);
  const parts = await inPairs(queries, () => {
    done++;
    if (done < n) progress();
  });
  const failed = parts.filter((p) => !p).length;
  if (parts.every((p) => !p)) throw new Error(OSM_DOWN.replace(', deshalb fehlen Orte', ''));

  const seen = new Map<string, Candidate>();
  for (const p of mapOsmElements(parts.flatMap((x) => x ?? []), intent)) {
    if (!seen.has(p.key)) seen.set(p.key, { place: p, ...locateOnLine(drive.line, p.lat, p.lon) });
  }
  const all = [...seen.values()];
  // Doppelte Einträge (Punkt und Gebäude) zusammenlegen, dann mit der Lage auf der Strecke weiterrechnen.
  const picked = pickCandidates(all, drive.distanceM);
  const byKey = new Map(picked.map((c) => [c.place.key, c]));
  const cands = mergeAll([picked.map((c) => c.place)]).map((p): Candidate => ({ ...byKey.get(p.key)!, place: p }));

  let places: Place[] = [];
  let estimated = false;
  if (cands.length) {
    opts.onProgress?.('Umwege werden berechnet …');
    const times = await fetchTimes(from, to, cands.map((c) => c.place)).catch(() => null);
    estimated = !times;
    places = finalizeRoute(cands, times, maxDetourMin);
  }

  const notes = [
    failed ? 'OpenStreetMap hat nicht für die ganze Strecke geantwortet, deshalb fehlen auf einem Teil der Strecke Orte.' : '',
    estimated ? 'Der Routendienst antwortet gerade nicht, die Umwege sind deshalb nur geschätzt.' : '',
  ].filter(Boolean);
  const res: SearchResponse = {
    query: q,
    intent: { id: intent.id, label: intent.label, kind: intent.kind },
    center: { lat: from.lat, lon: from.lon },
    radiusM: widthM,
    cached: false,
    fetchedAt: new Date().toISOString(),
    sources: [{ id: 'osm', ok: true, count: all.length }],
    places: enrichWithOff(places, await offJob),
    notice: notes.length ? notes.join(' ') : undefined,
    route: {
      from, to, line: drive.line, distanceM: drive.distanceM, durationS: drive.durationS, maxDetourMin, corridorM: widthM, roads: drive.roads,
      selection: all.length > picked.length || parts.some((p) => p?.length === PER_QUERY_LIMIT),
    },
  };
  if (!res.notice) cachePut(key, res);
  return res;
}
