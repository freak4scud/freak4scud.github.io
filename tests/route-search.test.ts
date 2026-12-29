import { afterEach, describe, expect, it, vi } from 'vitest';
import { searchAlongRoute } from '../src/lib/route';

const FROM = { lat: 50, lon: 7, label: 'A' };
const TO = { lat: 52, lon: 7, label: 'B' };
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });

function stub(osm: (nr: number) => Response) {
  let osmCalls = 0;
  const queries = new Set<string>();
  vi.stubGlobal('fetch', async (u: string, o?: RequestInit) => {
    if (u.includes('/route/')) return json({ code: 'Ok', routes: [{ distance: 222_000, duration: 7200, legs: [{ steps: [{ ref: 'A 3', distance: 9000 }] }], geometry: { coordinates: [[7, 50], [7, 51], [7, 52]] } }] });
    if (u.includes('/table/')) {
      const n = u.split('/driving/')[1].split('?')[0].split(';').length;
      return json({ code: 'Ok', durations: Array.from({ length: n }, (_, i) => Array(n).fill(i === 0 ? 7200 : 300)) });
    }
    if (u.includes('interpreter')) {
      if (!queries.has(String(o?.body))) osmCalls++;
      queries.add(String(o?.body));
      return osm(osmCalls);
    }
    throw new Error('offline');
  });
  return queries;
}
const pub = (id: number) => json({ elements: [{ type: 'node', id, lat: 50.1 + id * 0.2, lon: 7.01, tags: { name: `Pub ${id}x`, amenity: 'pub' } }] });

describe('searchAlongRoute', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fragt alle Abschnitte ab und berechnet den Umweg', async () => {
    const queries = stub(pub);
    const r = await searchAlongRoute('Guinness', FROM, TO, 30);
    expect(queries.size).toBe(4);
    expect(r.route!.roads).toEqual(['A3']);
    expect(r.notice).toBeUndefined();
    expect(r.places.length).toBeGreaterThan(1);
    expect(r.places.every((p) => p.stop!.detourS === 300)).toBe(true);
  }, 15_000);

  it('hört auf zu fragen, wenn Overpass überlastet ist', async () => {
    const queries = stub(() => json({}, 504));
    await expect(searchAlongRoute('Guinness', FROM, TO, 30)).rejects.toThrow('OpenStreetMap');
    expect(queries.size).toBeLessThanOrEqual(2);
  }, 15_000);
});
