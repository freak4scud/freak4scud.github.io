import { describe, expect, it } from 'vitest';
import { chainCounts, enrichWithOff, offSearchUrl } from '../shared/openfoodfacts';
import { resolveIntent } from '../shared/intents';
import type { Place } from '../shared/types';

const shop = (name: string, category: Place['category'] = 'einkaufen'): Place =>
  ({ key: name, name, category, lat: 0, lon: 0, ratings: [], photos: [], reviews: [], features: [], match: { level: 'likely', reasons: [] }, sourceIds: {} }) as unknown as Place;

describe('Open Food Facts', () => {
  it('zählt Ketten aus dem Feld stores', () => {
    const c = chainCounts([{ stores: 'REWE, Edeka' }, { stores: 'rewe,Lidl' }, { stores: '' }, {}]);
    expect(c.get('REWE')).toBe(2);
    expect(c.get('EDEKA')).toBe(1);
    expect(c.get('Lidl')).toBe(1);
  });

  it('ergänzt nur Läden passender Ketten', () => {
    const out = enrichWithOff([shop('REWE City'), shop('Kiosk am Eck'), shop('REWE Bar', 'kneipen')], new Map([['REWE', 3]]));
    expect(out[0].match.reasons).toEqual(['Laut Open Food Facts bei REWE erhältlich (3 Produkte)']);
    expect(out[1].match.reasons).toEqual([]);
    expect(out[2].match.reasons).toEqual([]);
  });

  it('sucht Ernährungsformen über das Label', () => {
    const url = offSearchUrl(resolveIntent('glutenfrei'), 'glutenfrei')!;
    expect(url).toContain('tag_1=en%3Ano-gluten');
    expect(url).not.toContain('search_terms');
    expect(offSearchUrl(resolveIntent('Guinness'), 'Guinness')).toContain('search_terms=Guinness');
  });
});
