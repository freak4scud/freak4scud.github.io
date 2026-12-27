import { describe, it, expect } from 'vitest';
import { resolveIntent } from '../shared/intents';
import { distanceM } from '../shared/geo';
import {
  buildCorridorQuery, finalizeRoute, formatDetour, formatDuration, lineLengthM, locateOnLine, pickCandidates, planCorridor, simplifyLine, splitLine, type Candidate, type LatLon,
} from '../shared/route';
import type { Place } from '../shared/types';

// Köln → Frankfurt → Würzburg, grob
const LINE: LatLon[] = [[50.94, 6.96], [50.35, 7.6], [50.11, 8.68], [49.79, 9.93]];
const place = (key: string, level: 'confirmed' | 'likely' = 'likely'): Place => ({
  key, name: key, category: 'kneipen', lat: 50, lon: 8, ratings: [], totalReviews: 0, photos: [], reviews: [], match: { level, reasons: ['x'] }, features: [], sourceIds: {},
});
const cand = (key: string, offM: number, alongM: number, level?: 'confirmed' | 'likely'): Candidate => ({ place: place(key, level), offM, alongM });

describe('Korridor', () => {
  it('kurze Strecke: volle Breite, eine oder zwei Abfragen; lange Strecke: schmaler, höchstens 4', () => {
    expect(planCorridor(20_000, 30)).toEqual({ widthM: 15_000, queries: 2 });
    expect(planCorridor(20_000, 10).widthM).toBe(5_000);
    const long = planCorridor(570_000, 30);
    expect(long.queries).toBe(4);
    expect(long.widthM).toBeGreaterThan(4_000);
    expect(long.widthM).toBeLessThan(5_000);
  });
  it('sucht nie breiter als für 30 Minuten', () => {
    expect(planCorridor(20_000, 90).widthM).toBe(15_000);
  });
  it('teilt die Strecke in gleich lange, lückenlose Abschnitte', () => {
    const parts = splitLine(LINE, 4);
    expect(parts).toHaveLength(4);
    parts.slice(1).forEach((p, i) => expect(p[0]).toEqual(parts[i][parts[i].length - 1]));
    for (const p of parts) expect(lineLengthM(p) / (lineLengthM(LINE) / 4)).toBeCloseTo(1, 2);
    expect(parts[3][parts[3].length - 1]).toEqual(LINE[3]);
  });
  it('Abfrage bleibt auch bei tausend Kurven unter der Grenze von bock-osm (6000 Zeichen)', () => {
    const wild: LatLon[] = Array.from({ length: 1000 }, (_, i) => [50 + i * 0.002, 7 + Math.sin(i) * 0.05]);
    for (const term of ['Guinness', 'Pommes', 'x'.repeat(60)]) {
      const q = buildCorridorQuery(resolveIntent(term), wild, 6000);
      expect(q.length).toBeLessThan(6000);
      expect(q.startsWith('[out:json]')).toBe(true);
    }
    expect(buildCorridorQuery(resolveIntent('Pizza'), LINE, 6000)).toContain('nwr(around:6000,50.9400,6.9600,50.3500,7.6000,');
  });
  it('vereinfacht gerade Stücke weg und behält Start und Ziel', () => {
    expect(simplifyLine([[50, 7], [50.5, 7], [51, 7]], 100)).toEqual([[50, 7], [51, 7]]);
  });
});

describe('Lage auf der Strecke', () => {
  it('misst Abstand und Kilometer ab Start', () => {
    const { offM, alongM } = locateOnLine([[50, 7], [51, 7]], 50.5, 7.1);
    expect(offM / distanceM(50.5, 7, 50.5, 7.1)).toBeCloseTo(1, 2);
    expect(alongM / distanceM(50, 7, 50.5, 7)).toBeCloseTo(1, 2);
  });
  it('verteilt die Auswahl über die Strecke, gesicherte zuerst', () => {
    const city = Array.from({ length: 200 }, (_, i) => cand(`stadt${i}`, i, 1000));
    const picked = pickCandidates([...city, cand('land', 9000, 95_000), cand('sicher', 5000, 1000, 'confirmed')], 100_000, 20);
    expect(picked).toHaveLength(20);
    expect(picked[0].place.key).toBe('sicher');
    expect(picked.map((c) => c.place.key)).toContain('land');
  });
});

describe('Umweg', () => {
  const cands = [cand('nah', 100, 5000), cand('genau30', 9000, 20_000), cand('zuweit', 9000, 30_000), cand('insel', 10, 40_000)];
  it('rechnet Start → Ort → Ziel minus Idealroute und lässt über 30 Minuten weg', () => {
    const out = finalizeRoute(cands, { direct: 3600, fromStart: [600, 2700, 2700, null], toEnd: [3120, 2700, 2701, 10] }, 30);
    expect(out.map((p) => [p.key, p.stop!.detourS])).toEqual([['nah', 120], ['genau30', 1800]]);
  });
  it('30 Minuten sind die Obergrenze, auch wenn mehr verlangt wird', () => {
    const out = finalizeRoute(cands, { direct: 0, fromStart: [0, 0, 3000, 0], toEnd: [0, 0, 0, 0] }, 90);
    expect(out.map((p) => p.key)).not.toContain('zuweit');
  });
  it('schätzt ohne Fahrzeiten und kennzeichnet das', () => {
    const [p] = finalizeRoute([cand('a', 1000, 0)], null, 30);
    expect(formatDetour(p.stop!)).toBe('ca. +4 Min. Umweg');
  });
  it('schreibt Zeiten lesbar', () => {
    expect(formatDuration(19_500)).toBe('5 Std. 25 Min.');
    expect(formatDuration(3600)).toBe('1 Std.');
    expect(formatDetour({ detourS: 0, estimated: false })).toBe('kein Umweg');
  });
});
