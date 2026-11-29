import { describe, it, expect } from 'vitest';
import { resolveIntent } from '../shared/intents';
import { combineRatings, mergeAll, finalize, nameSimilarity } from '../shared/rank';
import { buildOverpassQuery, mapOsmElements } from '../netlify/lib/providers/osm';
import { mapGooglePlaces, googleQueries } from '../netlify/lib/providers/google';
import { runProviders } from '../netlify/lib/search';
import type { Provider } from '../netlify/lib/providers/types';

const LAT = 50.9375, LON = 6.9603; // Köln

describe('intents', () => {
  it('recognises products and diets in different spellings', () => {
    expect(resolveIntent('Guinness').id).toBe('guinness');
    expect(resolveIntent('  GLUTEN-FREE ').id).toBe('glutenfrei');
    expect(resolveIntent('Döner').id).toBe('kebab');
    expect(resolveIntent('ohne Laktose').id).toBe('laktosefrei');
  });
  it('falls back to a free-text search and escapes regex characters', () => {
    const i = resolveIntent('Bubble Tea (Taro)');
    expect(i.kind).toBe('generic');
    expect(i.osmFilters[0]).toContain('Bubble Tea \\(Taro\\)');
  });
});

describe('osm', () => {
  it('collects venues in the radius once and filters only that set', () => {
    const q = buildOverpassQuery(resolveIntent('glutenfrei'), LAT, LON, 1500);
    expect(q).toContain('nwr(around:1500,50.937500,6.960300)["amenity"]["name"];');
    expect(q).toContain(')->.v;');
    expect(q).toContain('nwr.v["diet:gluten_free"~"^(yes|only|limited)$"];');
  });
  it('knows Pommes: friterie confirmed, plain Imbiss only likely', () => {
    const intent = resolveIntent('Pommes');
    expect(intent.id).toBe('pommes');
    const [fritten, imbiss] = mapOsmElements(
      [
        { type: 'node', id: 11, lat: LAT, lon: LON, tags: { name: 'Frittenwerk', amenity: 'fast_food', cuisine: 'french_fries' } },
        { type: 'node', id: 12, lat: LAT, lon: LON, tags: { name: 'Imbiss am Eck', amenity: 'fast_food' } },
      ],
      intent,
    );
    expect(fritten.match.level).toBe('confirmed');
    expect(imbiss.match.level).toBe('likely');
    expect(imbiss.match.reasons[0]).toContain('Pommes');
  });
  it('maps elements, confirms diet tags and categorises', () => {
    const intent = resolveIntent('glutenfrei');
    const places = mapOsmElements(
      [
        { type: 'node', id: 1, lat: LAT, lon: LON, tags: { name: 'Glutenfrei-Bäcker', shop: 'bakery', 'diet:gluten_free': 'only', opening_hours: 'Mo-Fr 07:00-18:00' } },
        { type: 'way', id: 2, center: { lat: LAT + 0.001, lon: LON }, tags: { name: 'Bio Markt', shop: 'supermarket', 'diet:gluten_free': 'yes', 'diet:vegan': 'yes' } },
        { type: 'node', id: 3, lat: LAT, lon: LON, tags: { name: 'Irgendeine Straße', highway: 'residential' } },
      ],
      intent,
    );
    expect(places).toHaveLength(2);
    expect(places[0]).toMatchObject({ category: 'cafes', kind: 'Bäckerei', match: { level: 'confirmed' } });
    expect(places[0].features).toContain('Glutenfrei');
    expect(places[1].features).toEqual(expect.arrayContaining(['Glutenfrei', 'Vegan']));
    expect(places[1].category).toBe('einkaufen');
  });
  it('only confirms Guinness when it is really recorded; Irish pubs are a strong hint', () => {
    const intent = resolveIntent('guinness');
    const [pub, tap, shop] = mapOsmElements(
      [
        { type: 'node', id: 1, lat: LAT, lon: LON, tags: { name: "O'Reilly's Irish Pub", amenity: 'pub' } },
        { type: 'node', id: 3, lat: LAT, lon: LON, tags: { name: 'Zum Fass', amenity: 'pub', brewery: 'Guinness;Kölsch' } },
        { type: 'node', id: 2, lat: LAT, lon: LON, tags: { name: 'REWE', shop: 'supermarket' } },
      ],
      intent,
    );
    expect(pub.match).toMatchObject({ level: 'likely', reasons: ['Irish Pub – Guinness sehr wahrscheinlich'] });
    expect(tap.match.level).toBe('confirmed');
    expect(shop.match.level).toBe('likely');
    expect(shop.match.reasons[0]).toContain('üblicherweise');
    expect(shop.category).toBe('einkaufen');
  });
});

describe('rating & merge', () => {
  it('weights by number of reviews', () => {
    const few = combineRatings([{ source: 'google', rating: 5, count: 2 }])!;
    const many = combineRatings([{ source: 'google', rating: 4.6, count: 900 }])!;
    expect(many).toBeGreaterThan(few);
    expect(combineRatings([])).toBeUndefined();
    expect(combineRatings([{ source: 'google', rating: 4, count: 100 }, { source: 'yelp', rating: 5, count: 100 }])).toBeCloseTo(4.5, 1);
  });
  it('compares names', () => {
    expect(nameSimilarity("O'Reilly's Irish Pub", 'OReillys Irish Pub Köln')).toBeGreaterThan(0.4);
    expect(nameSimilarity('REWE', 'Lidl')).toBe(0);
  });
  it('merges the same place from OSM and Google', () => {
    const intent = resolveIntent('guinness');
    const osm = mapOsmElements([{ type: 'node', id: 7, lat: LAT, lon: LON, tags: { name: 'The Corkonian', amenity: 'pub', opening_hours: 'Mo-Su 16:00-01:00' } }], intent);
    const google = mapGooglePlaces(
      [{ id: 'g1', displayName: { text: 'The Corkonian Irish Pub' }, location: { latitude: LAT + 0.0003, longitude: LON }, rating: 4.5, userRatingCount: 1200, types: ['pub', 'bar'], reviews: [{ rating: 5, text: { text: 'Bestes Guinness der Stadt!' } }] }],
      intent,
      'Guinness',
    );
    const merged = mergeAll([osm, google]);
    expect(merged).toHaveLength(1);
    expect(merged[0].sourceIds).toEqual({ osm: 'node/7', google: 'g1' });
    expect(merged[0].ratings[0].source).toBe('google');
    const [final] = finalize(merged, LAT, LON, 2000);
    expect(final.distanceM).toBeLessThan(50);
    expect(final.combinedRating).toBeGreaterThan(4.4);
  });
  it('drops places far outside the radius', () => {
    const p = mapOsmElements([{ type: 'node', id: 1, lat: LAT + 0.2, lon: LON, tags: { name: 'Weit weg', amenity: 'pub' } }], resolveIntent('bier'));
    expect(finalize(p, LAT, LON, 2000)).toHaveLength(0);
  });
  it('uses several Google queries for diets', () => {
    expect(googleQueries(resolveIntent('glutenfrei'))).toHaveLength(3);
  });
});

describe('runProviders', () => {
  const okProvider = (id: 'osm' | 'google', places: any[]): Provider => ({ id, label: id, note: '', unavailable: () => undefined, search: async () => places });
  it('keeps going when one source fails and confirms via review text', async () => {
    const intent = resolveIntent('guinness');
    const google = mapGooglePlaces([{ id: 'g2', displayName: { text: 'Kiosk am Eck' }, location: { latitude: LAT, longitude: LON }, rating: 4.1, userRatingCount: 30, types: ['convenience_store'], reviews: [{ rating: 5, text: { text: 'Hat sogar Guinness in Dosen' } }] }], intent, 'Guinness kaufen');
    const failing: Provider = { id: 'yelp' as any, label: 'Yelp', note: '', unavailable: () => undefined, search: async () => { throw new Error('boom'); } };
    const skipped: Provider = { id: 'osm', label: 'OSM', note: '', unavailable: () => 'aus', search: async () => [] };
    const r = await runProviders(intent, { lat: LAT, lon: LON, radiusM: 1000 }, [skipped, okProvider('google', google), failing]);
    expect(r.places).toHaveLength(1);
    expect(r.places[0].match.level).toBe('confirmed');
    expect(r.sources.find((s) => s.id === ('yelp' as any))).toMatchObject({ ok: false, error: 'boom' });
    expect(r.sources.find((s) => s.id === 'osm')).toMatchObject({ skipped: 'aus' });
  });
});

describe('overpass mirrors', () => {
  it('takes the first good answer and reports when all fail', async () => {
    const { queryOverpass } = await import('../shared/overpass');
    const ok = { type: 'node', id: 1, lat: 1, lon: 1, tags: { name: 'X', amenity: 'pub' } };
    const f = (async (url: string) =>
      url.includes('bad') ? new Response('busy', { status: 502 }) : new Response(JSON.stringify({ elements: [ok] }))) as any;
    expect(await queryOverpass('q', { endpoints: ['https://bad', 'https://good'], timeoutMs: 1000, fetchImpl: f })).toHaveLength(1);
    await expect(queryOverpass('q', { endpoints: ['https://bad'], timeoutMs: 1000, fetchImpl: f })).rejects.toThrow(/nicht erreichbar \(Overpass 502\)/);
  });
});
