import type { RouteAlert, SpeedCamera } from './types';
import { distanceM } from './geo';
import { locateOnLine, simplifyLine, type LatLon } from './route';

/** Verkehrsmeldungen, Unwetterwarnungen und Blitzer entlang einer Strecke: reine Auswertung, ohne Netz. */

/** Die gespeicherte Strecke weicht bis 50 m vom Straßenverlauf ab, dazu die Breite der Fahrbahnen. */
const ON_ROUTE_M = 150;

export interface OsrmStep {
  ref?: string;
  distance: number;
}

/** Autobahnen der Strecke („A 3“ → „A3“), längste zuerst; kurze Stücke unter 1 km sind meist nur Zufahrten. */
export function motorways(steps: OsrmStep[], max = 12): string[] {
  const km = new Map<string, number>();
  for (const s of steps) {
    for (const ref of (s.ref ?? '').split(';')) {
      const m = /^A\s?(\d+)$/.exec(ref.trim());
      if (m) km.set(`A${m[1]}`, (km.get(`A${m[1]}`) ?? 0) + s.distance);
    }
  }
  return [...km].filter(([, d]) => d >= 1000).sort((a, b) => b[1] - a[1]).slice(0, max).map(([r]) => r);
}

export interface AutobahnItem {
  identifier: string;
  title?: string;
  subtitle?: string;
  description?: string[];
  display_type?: string;
  future?: boolean;
  delayTimeValue?: string | number;
  abnormalTrafficType?: string;
  coordinate?: { lat: number | string; long: number | string };
  geometry?: { type: string; coordinates: [number, number][] };
}

const NOISE = /^(Ereignisnummer|Ereignismeldung|Zeitraum dieser|Die Baustelle ist|Beginn:|\(Ende der)|konnte nicht ermittelt werden/;

/** Meldung der Autobahn GmbH → Hinweis, wenn sie jetzt gilt, auf der Strecke liegt und die Fahrtrichtung passt. */
export function mapAutobahn(it: AutobahnItem, line: LatLon[]): RouteAlert | null {
  if (it.future) return null;
  let pts = it.geometry?.type === 'LineString' ? it.geometry.coordinates.map(([lon, lat]): LatLon => [lat, lon]) : [];
  if (!pts.length && it.coordinate) pts = [[Number(it.coordinate.lat), Number(it.coordinate.long)]];
  if (!pts.length || pts.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) return null;

  const probe = [0, 0.25, 0.5, 0.75, 1].map((t) => locateOnLine(line, ...pts[Math.round(t * (pts.length - 1))]));
  const on = probe.filter((p) => p.offM <= ON_ROUTE_M);
  // Gesperrte Auf- und Abfahrten zählen nur, wenn die Strecke wirklich darüber führt.
  if (on.length < (it.display_type === 'CLOSURE_ENTRY_EXIT' ? probe.length : 3)) return null;
  // Die Linie zeigt in Fahrtrichtung: läuft sie der Strecke entgegen, betrifft die Meldung die Gegenfahrbahn.
  if (on[on.length - 1].alongM < on[0].alongM - 50) return null;

  const delay = Number(it.delayTimeValue);
  const jam = delay > 0 || /TRAFFIC/.test(it.abnormalTrafficType ?? '') || /\bstau|stockend/i.test(`${it.title} ${it.description?.join(' ')}`);
  const type = it.display_type ?? '';
  const kind = type.startsWith('CLOSURE') ? 'sperrung' : type.includes('ROADWORKS') ? 'baustelle' : jam ? 'stau' : 'warnung';
  const lines = (it.description ?? []).map((s) => s.trim().replace(/^- /, '')).filter((s) => s && !NOISE.test(s));
  return {
    id: it.identifier,
    kind,
    title: [it.title?.replace(' | ', ': '), it.subtitle?.trim().replace('->', '→')].filter(Boolean).join(' · '),
    text: [...new Set(lines)].slice(0, 3).join(' · '),
    delayMin: delay > 0 ? Math.round(delay) : undefined,
    alongM: Math.round(on[0].alongM),
    lat: pts[0][0],
    lon: pts[0][1],
  };
}

/** Punkte im Abstand von etwa 30 km (höchstens 12), an denen nach Unwettern gefragt wird. */
export function samplePoints(line: LatLon[], everyM = 30_000, max = 12): { lat: number; lon: number; alongM: number }[] {
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + distanceM(...line[i - 1], ...line[i]));
  const total = cum[cum.length - 1];
  const n = Math.min(max, Math.max(2, Math.ceil(total / everyM) + 1));
  return Array.from({ length: n }, (_, k) => {
    const at = (total * k) / (n - 1);
    let i = 1;
    while (i < line.length - 1 && cum[i] < at) i++;
    const len = cum[i] - cum[i - 1];
    const t = len ? (at - cum[i - 1]) / len : 0;
    return { lat: line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, lon: line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t, alongM: at };
  });
}

export interface WeatherAlert {
  alert_id?: string | number;
  id: string | number;
  event_de?: string;
  headline_de?: string;
  description_de?: string;
  onset?: string;
  expires?: string | null;
}

const when = (iso: string) => new Date(iso).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });

/** Unwetterwarnungen je Messpunkt → jede Warnung einmal, dort wo sie auf der Strecke beginnt; nur für die nächsten 24 Stunden. */
export function mapWeather(found: { lat: number; lon: number; alongM: number; alerts: WeatherAlert[] }[], now = Date.now()): RouteAlert[] {
  const out = new Map<string, RouteAlert>();
  for (const p of found) {
    for (const a of p.alerts) {
      if (a.onset && Date.parse(a.onset) > now + 24 * 3600_000) continue;
      if (a.expires && Date.parse(a.expires) < now) continue;
      const key = a.event_de ?? String(a.id);
      if (out.has(key)) continue;
      const time = [a.onset && Date.parse(a.onset) > now ? `ab ${when(a.onset)}` : '', a.expires ? `bis ${when(a.expires)}` : ''].filter(Boolean).join(' ');
      out.set(key, {
        id: `dwd:${a.alert_id ?? a.id}`,
        kind: 'wetter',
        title: a.headline_de ?? a.event_de ?? 'Wetterwarnung',
        text: [time, a.description_de].filter(Boolean).join(' · '),
        alongM: Math.round(p.alongM),
        lat: p.lat,
        lon: p.lon,
      });
    }
  }
  return [...out.values()];
}

/** Rechtecke [Süd, Nord, West, Ost], die sicher ganz in Deutschland liegen. */
const INLAND = [
  [50.2, 51.8, 6.9, 11.9],
  [49.1, 53.5, 8.3, 11.9],
];
const isInland = (line: LatLon[]) => line.every(([la, lo]) => INLAND.some(([s, n, w, e]) => la >= s && la <= n && lo >= w && lo <= e));

/**
 * Feste Blitzer aus OpenStreetMap, nur in Deutschland: in der Schweiz ist es verboten, Blitzer-Standorte
 * weiterzugeben. Die Landesprüfung ist für Overpass teuer: sie läuft deshalb erst über die wenigen gefundenen
 * Blitzer und entfällt, wenn die Strecke sicher im Inland bleibt. Bleibt unter der Längengrenze von bock-osm.
 */
export function buildCameraQuery(line: LatLon[]): string {
  let tol = 50;
  let pts = line;
  while (pts.length > 250) pts = simplifyLine(line, (tol *= 1.6));
  const coords = pts.map(([la, lo]) => `${la.toFixed(4)},${lo.toFixed(4)}`).join(',');
  const find = `[out:json][timeout:25];\nnode(around:${Math.round(tol + 100)},${coords})["highway"="speed_camera"]`;
  if (isInland(line)) return `${find};\nout 500;`;
  return `${find}->.c;\narea["ISO3166-1"="DE"]["admin_level"="2"]->.de;\nnode.c(area.de);\nout 500;`;
}

/** Städte und Regionen, die ihre Messstellen als offene Daten anbieten. Neue Quelle = neuer Eintrag. */
export interface CameraFeed {
  name: string;
  url: string;
  lat: number;
  lon: number;
  /** Nur laden, wenn die Strecke so nah vorbeiführt. */
  nearM: number;
  read: (p: Record<string, unknown>) => { mobile: boolean; text: string };
}

export const CAMERA_FEEDS: CameraFeed[] = [
  {
    name: 'Stadt Bottrop',
    url: 'https://gis.bottrop.de/arcgis/services/Themenkarten/Blitzerstandorte/MapServer/WFSServer?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAME=Blitzerstandorte&OUTPUTFORMAT=GEOJSON&SRSNAME=EPSG:4326',
    lat: 51.57, lon: 6.92, nearM: 12_000,
    read: (p) => ({ mobile: p.Art !== 'Stationär', text: [p['Straße'], p['zulässige_Geschwindigkeit']].filter((x) => x && x !== 'null').join(', ') }),
  },
  {
    name: 'TechnologieRegion Karlsruhe',
    url: 'https://mobil.trk.de/geoserver/TBA/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=TBA%3Ablitzer&outputFormat=application%2Fjson&srsName=EPSG:4326',
    lat: 49.0, lon: 8.38, nearM: 15_000,
    read: (p) => ({ mobile: false, text: [p.standort, p.gemeinde].filter(Boolean).join(', ') }),
  },
];

export function readFeed(feed: CameraFeed, json: { features?: { geometry?: { coordinates?: number[] } | null; properties?: Record<string, unknown> }[] }): Omit<SpeedCamera, 'alongM'>[] {
  return (json.features ?? []).flatMap((f) => {
    const [a, b] = f.geometry?.coordinates ?? [];
    if (!Number.isFinite(a) || !Number.isFinite(b)) return [];
    // Manche Dienste liefern Breite vor Länge; in Deutschland ist die Breite immer der größere Wert.
    return [{ lat: Math.max(a, b), lon: Math.min(a, b), ...feed.read(f.properties ?? {}), source: feed.name }];
  });
}

/** Nur Blitzer direkt an der Strecke, in Fahrtreihenfolge; derselbe Blitzer aus zwei Quellen (unter 60 m) nur einmal. */
export function camerasOnRoute(all: Omit<SpeedCamera, 'alongM'>[], line: LatLon[]): SpeedCamera[] {
  const out: SpeedCamera[] = [];
  for (const c of all) {
    const { offM, alongM } = locateOnLine(line, c.lat, c.lon);
    if (offM > 100) continue;
    if (out.some((o) => distanceM(o.lat, o.lon, c.lat, c.lon) < 60)) continue;
    out.push({ ...c, alongM: Math.round(alongM) });
  }
  return out.sort((a, b) => a.alongM - b.alongM);
}
