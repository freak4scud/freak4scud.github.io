import { describe, expect, it } from 'vitest';
import { CAMERA_FEEDS, buildCameraQuery, camerasOnRoute, mapAutobahn, mapWeather, motorways, readFeed, samplePoints, type AutobahnItem } from '../shared/alerts';
import type { LatLon } from '../shared/route';

// Strecke genau nach Norden
const LINE: LatLon[] = [[50, 7], [51, 7]];
const item = (coords: [number, number][], more: Partial<AutobahnItem> = {}): AutobahnItem => ({
  identifier: 'x', title: 'A3 | Nord - Süd', subtitle: ' Köln -> Frankfurt', display_type: 'WARNING', future: false,
  description: ['Beginn: 28.12.26 um 12:03 Uhr', '', 'Ereignismeldung:', '- Fahrbahnschäden', 'Ereignisnummer: 1'], geometry: { type: 'LineString', coordinates: coords }, ...more,
});
const north: [number, number][] = [[7, 50.4], [7, 50.5], [7, 50.6]];

describe('Autobahnen', () => {
  it('liest die Nummern aus der Route, längste zuerst, ohne kurze Zufahrten und Bundesstraßen', () => {
    expect(motorways([{ ref: 'A 59', distance: 9000 }, { ref: 'A 3; E 35', distance: 90_000 }, { ref: 'B 55', distance: 9000 }, { ref: 'A 4', distance: 300 }, { distance: 5 }])).toEqual(['A3', 'A59']);
  });
});

describe('Verkehrsmeldungen', () => {
  it('nimmt Meldungen auf der Strecke und kürzt den Text', () => {
    expect(mapAutobahn(item(north), LINE)).toMatchObject({ kind: 'warnung', title: 'A3: Nord - Süd · Köln → Frankfurt', text: 'Fahrbahnschäden' });
  });
  it('lässt Gegenrichtung, andere Orte und Künftiges weg', () => {
    expect(mapAutobahn(item([...north].reverse()), LINE)).toBeNull();
    expect(mapAutobahn(item(north.map(([x, y]) => [x + 0.1, y])), LINE)).toBeNull();
    expect(mapAutobahn(item(north, { future: true }), LINE)).toBeNull();
  });
  it('erkennt Stau mit Verzögerung, Sperrung und Baustelle', () => {
    expect(mapAutobahn(item(north, { delayTimeValue: '12' }), LINE)).toMatchObject({ kind: 'stau', delayMin: 12 });
    expect(mapAutobahn(item(north, { display_type: 'CLOSURE' }), LINE)!.kind).toBe('sperrung');
    expect(mapAutobahn(item(north, { display_type: 'SHORT_TERM_ROADWORKS' }), LINE)!.kind).toBe('baustelle');
  });
  it('gesperrte Ausfahrt zählt nicht, wenn die Strecke daran vorbeiführt', () => {
    const ramp: [number, number][] = [[7, 50.5], [7.0005, 50.501], [7.001, 50.502], [7.004, 50.503], [7.008, 50.504]];
    expect(mapAutobahn(item(ramp, { display_type: 'CLOSURE_ENTRY_EXIT' }), LINE)).toBeNull();
  });
});

describe('Unwetter', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  const a = { id: 1, event_de: 'GLATTEIS', headline_de: 'Amtliche WARNUNG vor GLATTEIS', onset: '2026-12-28T18:00:00Z', expires: '2026-12-29T06:00:00Z' };
  it('zeigt jede Warnung einmal und nur für die nächsten 24 Stunden', () => {
    const p = { lat: 50, lon: 7 };
    const out = mapWeather([
      { ...p, alongM: 0, alerts: [{ ...a, id: 2, event_de: 'STURM', onset: '2026-12-30T00:00:00Z' }] },
      { ...p, alongM: 30_000, alerts: [a] },
      { ...p, alongM: 60_000, alerts: [{ ...a, id: 3 }, { ...a, id: 4, event_de: 'NEBEL', expires: '2026-12-28T11:00:00Z' }] },
    ], now);
    expect(out.map((x) => [x.title, x.alongM])).toEqual([['Amtliche WARNUNG vor GLATTEIS', 30_000]]);
    expect(out[0].text).toContain('19:00');
  });
  it('fragt Start, Ziel und dazwischen ab, höchstens 12 Punkte', () => {
    const s = samplePoints(LINE);
    expect(s[0].lat).toBe(50);
    expect(s[s.length - 1].lat).toBeCloseTo(51);
    expect(samplePoints([[47, 7], [55, 7]])).toHaveLength(12);
  });
});

describe('Blitzer', () => {
  it('Abfrage bleibt unter 6000 Zeichen und fragt nur Deutschland', () => {
    const wild: LatLon[] = Array.from({ length: 3000 }, (_, i) => [48 + i * 0.002, 10 + Math.sin(i / 5) * 0.05]);
    const q = buildCameraQuery(wild);
    expect(q.length).toBeLessThan(6000);
    expect(q.startsWith('[out:json]')).toBe(true);
    expect(q).toContain('node.c(area.de)');
  });
  it('spart die Landesprüfung im Inland, nicht in Grenznähe', () => {
    expect(buildCameraQuery([[50.94, 6.96], [50.73, 7.1]])).not.toContain('area');
    expect(buildCameraQuery([[48.0, 7.85], [47.37, 8.54]])).toContain('node.c(area.de)');
  });
  it('liest Bottrop (Breite zuerst) und legt Doppelte zusammen', () => {
    const [cam] = readFeed(CAMERA_FEEDS[0], { features: [{ geometry: { coordinates: [50.5, 7.0002] }, properties: { Art: 'Mobil', 'Straße': 'Alter Postweg', 'zulässige_Geschwindigkeit': '70 km/h' } }, { geometry: null }] });
    expect(cam).toMatchObject({ lat: 50.5, lon: 7.0002, mobile: true, text: 'Alter Postweg, 70 km/h' });
    const out = camerasOnRoute([cam, { ...cam, lat: 50.5002, source: 'OpenStreetMap' }, { ...cam, lon: 7.01 }], LINE);
    expect(out).toHaveLength(1);
    expect(out[0].alongM / 1000).toBeCloseTo(55.6, 0);
  });
});
