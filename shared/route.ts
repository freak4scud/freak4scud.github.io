import type { Place } from './types';
import type { Intent } from './intents';
import { distanceM } from './geo';
import { combineRatings } from './rank';

/** Logik für „Suche entlang der Strecke“: Korridor um die Route, Overpass-Abfragen, Umweg je Ort. */

/** [lat, lon] */
export type LatLon = [number, number];

/** Mehr Umweg als das nimmt niemand in Kauf (Vorgabe: höchstens 30 Minuten zur Idealroute). */
export const MAX_DETOUR_MIN = 30;
export const DETOUR_STEPS = [5, 10, 15, 20, 30];

/** Fläche, die eine einzelne Overpass-Abfrage in vertretbarer Zeit schafft (entspricht etwa 20 km Umkreis). */
const AREA_PER_QUERY_KM2 = 1200;
/** Mehr Abfragen am Stück verstoßen gegen die faire Nutzung der Overpass-Server (sie sperren dann die Adresse). */
const MAX_QUERIES = 4;
/** So viele Treffer liefert eine Abfrage höchstens. */
export const PER_QUERY_LIMIT = 600;
/** OSRM rechnet je Anfrage mit höchstens 100 Punkten; Start und Ziel gehen davon ab. */
export const MAX_CANDIDATES = 90;
const MAX_QUERY_POINTS = 80;

export function lineLengthM(line: LatLon[]): number {
  let sum = 0;
  for (let i = 1; i < line.length; i++) sum += distanceM(line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]);
  return sum;
}

/**
 * Wie weit links und rechts der Strecke gesucht wird und in wie viele Abfragen das aufgeteilt ist.
 * Je Umweg-Minute 500 m (hin und zurück bei 60 km/h). Bei langen Strecken wird der Streifen schmaler,
 * damit die kostenlosen Server die Menge schaffen.
 */
export function planCorridor(lengthM: number, maxDetourMin: number): { widthM: number; queries: number } {
  const lengthKm = Math.max(lengthM / 1000, 0.1);
  const wish = Math.min(maxDetourMin, MAX_DETOUR_MIN) * 0.5;
  const widthKm = Math.max(2, Math.min(wish, (AREA_PER_QUERY_KM2 * MAX_QUERIES) / (2 * lengthKm)));
  const area = 2 * widthKm * lengthKm + Math.PI * widthKm ** 2;
  return { widthM: Math.round(widthKm * 1000), queries: Math.min(MAX_QUERIES, Math.max(1, Math.ceil(area / AREA_PER_QUERY_KM2))) };
}

/** Teilt die Strecke in n gleich lange Abschnitte. */
export function splitLine(line: LatLon[], n: number): LatLon[][] {
  const total = lineLengthM(line);
  if (n <= 1 || total === 0) return [line];
  const step = total / n;
  const out: LatLon[][] = [];
  let part: LatLon[] = [line[0]];
  let done = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const len = distanceM(a[0], a[1], b[0], b[1]);
    while (out.length < n - 1 && done + len >= step * (out.length + 1)) {
      const t = len ? (step * (out.length + 1) - done) / len : 0;
      const cut: LatLon = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      out.push([...part, cut]);
      part = [cut];
    }
    part.push(b);
    done += len;
  }
  out.push(part);
  return out;
}

/** Abstand eines Punkts zu a–b in Metern und Lage dazwischen (0..1); eben gerechnet, für diese Längen genau genug. */
function toSegment(p: LatLon, a: LatLon, b: LatLon): { off: number; t: number } {
  const ky = 111_195;
  const kx = ky * Math.cos((p[0] * Math.PI) / 180);
  const bx = (b[1] - a[1]) * kx;
  const by = (b[0] - a[0]) * ky;
  const px = (p[1] - a[1]) * kx;
  const py = (p[0] - a[0]) * ky;
  const len2 = bx * bx + by * by;
  const t = len2 ? Math.max(0, Math.min(1, (px * bx + py * by) / len2)) : 0;
  return { off: Math.hypot(px - t * bx, py - t * by), t };
}

/** Douglas-Peucker. */
export function simplifyLine(line: LatLon[], toleranceM: number): LatLon[] {
  if (line.length <= 2) return line;
  let max = 0;
  let at = 0;
  for (let i = 1; i < line.length - 1; i++) {
    const { off } = toSegment(line[i], line[0], line[line.length - 1]);
    if (off > max) {
      max = off;
      at = i;
    }
  }
  if (max <= toleranceM) return [line[0], line[line.length - 1]];
  return [...simplifyLine(line.slice(0, at + 1), toleranceM).slice(0, -1), ...simplifyLine(line.slice(at), toleranceM)];
}

/** Overpass-Abfrage für einen Streckenabschnitt; gleicher Aufbau wie buildOverpassQuery, nur um eine Linie herum. */
export function buildCorridorQuery(intent: Intent, line: LatLon[], widthM: number, timeoutS = 25): string {
  let tol = 100;
  let pts = simplifyLine(line, tol);
  while (pts.length > MAX_QUERY_POINTS) pts = simplifyLine(line, (tol *= 1.6));
  const around = `(around:${Math.round(widthM)},${pts.map(([la, lo]) => `${la.toFixed(4)},${lo.toFixed(4)}`).join(',')})`;
  const venues = ['amenity', 'shop', 'craft'].map((k) => `  nwr${around}["${k}"]["name"];`).join('\n');
  const lines = intent.osmFilters.map((f) => `  nwr.v${f};`).join('\n');
  return `[out:json][timeout:${timeoutS}];\n(\n${venues}\n)->.v;\n(\n${lines}\n);\nout center tags ${PER_QUERY_LIMIT};`;
}

/** Nächster Punkt der Strecke: Abstand zur Strecke und Entfernung ab Start (jeweils Meter). */
export function locateOnLine(line: LatLon[], lat: number, lon: number): { offM: number; alongM: number } {
  let best = { offM: Infinity, alongM: 0 };
  let done = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const len = distanceM(a[0], a[1], b[0], b[1]);
    const { off, t } = toSegment([lat, lon], a, b);
    if (off < best.offM) best = { offM: off, alongM: done + t * len };
    done += len;
  }
  return best;
}

export type Candidate = { place: Place; offM: number; alongM: number };

/**
 * Wählt die Orte aus, für die der Umweg genau berechnet wird: gleichmäßig über die Strecke verteilt,
 * je Abschnitt erst gesicherte Treffer, dann die nächsten an der Strecke. So füllt eine Großstadt
 * nicht die ganze Liste.
 */
export function pickCandidates(all: Candidate[], lengthM: number, max = MAX_CANDIDATES, stages = 10): Candidate[] {
  const buckets: Candidate[][] = Array.from({ length: stages }, () => []);
  for (const c of all) buckets[Math.min(stages - 1, Math.floor((c.alongM / Math.max(lengthM, 1)) * stages))].push(c);
  const level = (c: Candidate) => (c.place.match.level === 'confirmed' ? 0 : 1);
  for (const b of buckets) b.sort((x, y) => level(x) - level(y) || x.offM - y.offM);
  const out: Candidate[] = [];
  for (let i = 0; out.length < max && buckets.some((b) => i < b.length); i++) {
    for (const b of buckets) if (i < b.length && out.length < max) out.push(b[i]);
  }
  return out;
}

/** Grobe Schätzung, wenn der Routendienst keine Fahrzeiten liefert: Luftlinie × 1,4 bei 50 km/h, hin und zurück. */
export const estimateDetourS = (offM: number) => Math.round((2 * offM * 1.4) / (50 / 3.6));

/**
 * Umweg = (Start → Ort) + (Ort → Ziel) − (Start → Ziel), alles reine Fahrzeit.
 * Orte über der Grenze oder ohne Straßenanbindung fallen raus.
 */
export function finalizeRoute(
  cands: Candidate[],
  times: { direct: number; fromStart: (number | null)[]; toEnd: (number | null)[] } | null,
  maxDetourMin: number,
): Place[] {
  const limit = Math.min(maxDetourMin, MAX_DETOUR_MIN) * 60;
  const out: Place[] = [];
  cands.forEach(({ place, offM, alongM }, i) => {
    let detourS: number;
    if (times) {
      const a = times.fromStart[i];
      const b = times.toEnd[i];
      if (a == null || b == null) return;
      detourS = Math.max(0, Math.round(a + b - times.direct));
    } else detourS = estimateDetourS(offM);
    if (detourS > limit) return;
    out.push({
      ...place,
      distanceM: Math.round(alongM),
      combinedRating: combineRatings(place.ratings),
      totalReviews: place.ratings.reduce((s, r) => s + r.count, 0),
      stop: { detourS, alongM: Math.round(alongM), estimated: !times },
    });
  });
  return out.sort((a, b) => a.stop!.detourS - b.stop!.detourS);
}

export function formatDuration(s: number): string {
  const min = Math.round(s / 60);
  if (min < 60) return `${min} Min.`;
  return `${Math.floor(min / 60)} Std.${min % 60 ? ` ${min % 60} Min.` : ''}`;
}

export function formatDetour(stop: { detourS: number; estimated: boolean }): string {
  const min = Math.ceil(stop.detourS / 60);
  if (min < 1) return 'kein Umweg';
  return `${stop.estimated ? 'ca. ' : ''}+${min} Min. Umweg`;
}
