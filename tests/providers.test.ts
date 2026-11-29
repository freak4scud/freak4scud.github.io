import { describe, it, expect } from 'vitest';
import { mapFoursquare } from '../netlify/lib/providers/foursquare';
import { mapTripadvisor } from '../netlify/lib/providers/tripadvisor';
import { mergeAll, finalize } from '../shared/rank';

const LAT = 50.9375, LON = 6.9603;

describe('extra rating sources', () => {
  it('maps Foursquare (0–10 → 0–5) with tips and photos', () => {
    const [p] = mapFoursquare(
      [{ fsq_place_id: 'f1', name: 'The Corkonian', latitude: LAT, longitude: LON, categories: [{ name: 'Pub' }], rating: 8.6, stats: { total_ratings: 120 }, tips: [{ text: 'Guinness top!' }], photos: [{ prefix: 'https://x/', suffix: '/a.jpg' }] }],
      'guinness',
    );
    expect(p.ratings[0]).toMatchObject({ source: 'foursquare', rating: 4.3, count: 120 });
    expect(p.category).toBe('kneipen');
    expect(p.reviews[0].text).toBe('Guinness top!');
    expect(p.photos[0].url).toBe('https://x/original/a.jpg');
  });
  it('maps Tripadvisor details', () => {
    const [p] = mapTripadvisor(
      [{ location_id: '99', name: 'Corkonian Irish Pub', latitude: String(LAT + 0.0002), longitude: String(LON), rating: '4.5', num_reviews: '812', web_url: 'https://tripadvisor.de/x', subcategory: [{ name: 'sit_down', localized_name: 'Bar/Pub' }], cuisine: [{ name: 'irish', localized_name: 'Irisch' }] }],
      'guinness',
    );
    expect(p.ratings[0]).toMatchObject({ source: 'tripadvisor', rating: 4.5, count: 812 });
    expect(p.category).toBe('kneipen');
    expect(p.match.reasons[0]).toContain('Irisch');
  });
  it('merges ratings of the same pub from several sources', () => {
    const fsq = mapFoursquare([{ fsq_place_id: 'f1', name: 'The Corkonian', latitude: LAT, longitude: LON, categories: [{ name: 'Pub' }], rating: 8, stats: { total_ratings: 100 } }], 'x');
    const ta = mapTripadvisor([{ location_id: '99', name: 'Corkonian Irish Pub', latitude: String(LAT + 0.0002), longitude: String(LON), rating: '4.5', num_reviews: '800' }], 'x');
    const [m] = finalize(mergeAll([ta, fsq]), LAT, LON, 2000);
    expect(m.ratings.map((r) => r.source).sort()).toEqual(['foursquare', 'tripadvisor']);
    expect(m.totalReviews).toBe(900);
    expect(m.combinedRating).toBeGreaterThan(4.3);
  });
});
