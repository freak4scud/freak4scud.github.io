import { describe, expect, it } from 'vitest';
import { categorizeApify, mapApifyPlaces } from '../shared/apify';
import { resolveIntent } from '../shared/intents';
import { mergeAll } from '../shared/rank';

describe('Apify (Google Maps)', () => {
  it('ordnet deutsche Google-Kategorien zu', () => {
    expect(categorizeApify(['Imbiss'])).toBe('restaurants');
    expect(categorizeApify(['Irish Pub'])).toBe('kneipen');
    expect(categorizeApify(['Bäckerei'])).toBe('cafes');
    expect(categorizeApify(['Supermarkt'])).toBe('einkaufen');
    expect(categorizeApify(['Bierhalle'])).toBe('kneipen');
    expect(categorizeApify(['Fish-&-Chips-Takeaway'])).toBe('restaurants');
  });
  it('macht aus Apify-Treffern Orte und führt sie mit OSM zusammen', () => {
    const intent = resolveIntent('Pommes');
    const g = mapApifyPlaces(
      [
        { placeId: 'abc', title: 'Fritten Werk', categoryName: 'Imbiss', location: { lat: 50.94, lng: 6.95 }, totalScore: 4.5, reviewsCount: 210, openingHours: [{ day: 'Montag', hours: '11–22 Uhr' }] },
        { title: 'Zu', location: { lat: 50.9, lng: 6.9 }, permanentlyClosed: true },
      ],
      intent,
      'Pommes frites',
    );
    expect(g).toHaveLength(1);
    expect(g[0].ratings[0]).toMatchObject({ source: 'google', rating: 4.5, count: 210 });
    const osm = { ...g[0], key: 'osm:node/1', name: 'Fritten Werk Köln', ratings: [], lat: 50.94005, sourceIds: { osm: 'node/1' } };
    const merged = mergeAll([[osm], g]);
    expect(merged).toHaveLength(1);
    expect(merged[0].ratings[0].rating).toBe(4.5);
  });
});
