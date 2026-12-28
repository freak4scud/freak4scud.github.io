import { useEffect, useState } from 'react';
import type { RouteAlert, RouteInfo, SpeedCamera } from '../../shared/types';
import {
  CAMERA_FEEDS, buildCameraQuery, camerasOnRoute, mapAutobahn, mapWeather, readFeed, samplePoints, type AutobahnItem, type WeatherAlert,
} from '../../shared/alerts';
import { locateOnLine } from '../../shared/route';
import { queryOsmCached } from './api';

/**
 * Meldungen zur Strecke, nur aus kostenlosen Quellen ohne Schlüssel: Autobahn GmbH (Staus, Sperrungen, Baustellen,
 * Gefahren) und Deutscher Wetterdienst über Bright Sky. Bleiben 5 Minuten im Arbeitsspeicher.
 */
const SERVICES = ['warning', 'closure', 'roadworks'] as const;
const FRESH_MS = 5 * 60_000;

export interface AlertsResult {
  at: number;
  alerts: RouteAlert[];
  /** Quellen, die gar nicht oder nur teilweise geantwortet haben. */
  failed: string[];
}

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (r.status === 204) return {} as T;
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json()) as T;
}

/** Höchstens vier Anfragen gleichzeitig; gescheiterte sind null. */
async function pool<A, T>(items: A[], job: (a: A) => Promise<T>): Promise<(T | null)[]> {
  const out: (T | null)[] = items.map(() => null);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await job(items[i]).catch(() => null);
    }
  };
  await Promise.all([1, 2, 3, 4].map(worker));
  return out;
}

export async function loadAlerts(route: RouteInfo): Promise<AlertsResult> {
  const wanted = route.roads.flatMap((road) => SERVICES.map((service) => ({ road, service })));
  const points = samplePoints(route.line);
  const [traffic, weather] = await Promise.all([
    pool(wanted, ({ road, service }) =>
      getJson<Record<string, AutobahnItem[]>>(`https://verkehr.autobahn.de/o/autobahn/${road}/services/${service}`).then((j) => j[service] ?? []),
    ),
    pool(points, (p) => getJson<{ alerts?: WeatherAlert[] }>(`https://api.brightsky.dev/alerts?lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}`).then((j) => ({ ...p, alerts: j.alerts ?? [] }))),
  ]);
  const byId = new Map<string, RouteAlert>();
  for (const it of traffic.flatMap((x) => x ?? [])) {
    const a = mapAutobahn(it, route.line);
    if (a) byId.set(a.id, a);
  }
  const alerts = [...byId.values(), ...mapWeather(weather.filter((w) => w !== null))].sort((a, b) => a.alongM - b.alongM);
  const failed = [traffic.includes(null) ? 'Autobahn GmbH' : '', weather.includes(null) ? 'Deutscher Wetterdienst' : ''].filter(Boolean);
  return { at: Date.now(), alerts, failed };
}

export interface CamerasResult {
  cameras: SpeedCamera[];
  failed: string[];
}

/** Blitzer an der Strecke aus OpenStreetMap und offenen Daten der Städte. */
export async function loadCameras(route: RouteInfo): Promise<CamerasResult> {
  const feeds = CAMERA_FEEDS.filter((f) => locateOnLine(route.line, f.lat, f.lon).offM < f.nearM);
  const [osm, ...rest] = await Promise.all([
    queryOsmCached(buildCameraQuery(route.line))
      .then((els) => els.flatMap((e) => (e.lat != null && e.lon != null ? [{ lat: e.lat, lon: e.lon, mobile: false, text: e.tags?.maxspeed ? `${e.tags.maxspeed} km/h` : '', source: 'OpenStreetMap' }] : [])))
      .catch(() => null),
    ...feeds.map((f) => getJson<Parameters<typeof readFeed>[1]>(f.url).then((j) => readFeed(f, j)).catch(() => null)),
  ]);
  const failed = [osm ? '' : 'OpenStreetMap', ...feeds.map((f, i) => (rest[i] ? '' : f.name))].filter(Boolean);
  return { cameras: camerasOnRoute([osm, ...rest].flatMap((x) => x ?? []), route.line), failed };
}

const memo = new Map<string, AlertsResult>();
const keyOf = (r: RouteInfo) => `${r.from.lat},${r.from.lon};${r.to.lat},${r.to.lon}`;

/** Lädt die Meldungen, sobald eine Strecke da ist; Blitzer erst, wenn die Person sie ausdrücklich anfordert. */
export function useRouteAlerts(route: RouteInfo | undefined) {
  const key = route ? keyOf(route) : '';
  const [result, setResult] = useState<AlertsResult | null>(null);
  const [cams, setCams] = useState<CamerasResult | 'laden' | null>(null);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    setCams(null);
  }, [key]);

  useEffect(() => {
    setResult(null);
    if (!route) return;
    const hit = memo.get(key);
    if (hit && Date.now() - hit.at < FRESH_MS) return setResult(hit);
    let gone = false;
    loadAlerts(route).then((r) => {
      if (!r.failed.length) memo.set(key, r);
      if (!gone) setResult(r);
    });
    return () => {
      gone = true;
    };
  }, [key, turn]);

  // Antwort nur übernehmen, wenn noch auf genau dieses Laden gewartet wird (nicht neue Strecke, nicht ausgeblendet).
  const [camsKey, setCamsKey] = useState('');
  useEffect(() => {
    if (cams !== 'laden' || !route || camsKey !== key) return;
    let gone = false;
    loadCameras(route).then((r) => !gone && setCams(r));
    return () => {
      gone = true;
    };
  }, [cams, camsKey, key]);

  return {
    result,
    cams: camsKey === key ? cams : null,
    reload: () => {
      memo.delete(key);
      setTurn((n) => n + 1);
    },
    showCams: () => {
      setCamsKey(key);
      setCams('laden');
    },
    hideCams: () => setCams(null),
  };
}
