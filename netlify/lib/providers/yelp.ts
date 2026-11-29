import type { Provider } from './types';
import type { Place } from '../../../shared/types';
import { categorizeYelp } from '../../../shared/categories';
import { env } from '../env';

interface YBiz {
  id: string;
  name: string;
  rating?: number;
  review_count?: number;
  url?: string;
  image_url?: string;
  is_closed?: boolean;
  coordinates?: { latitude: number; longitude: number };
  location?: { display_address?: string[] };
  display_phone?: string;
  categories?: { alias: string; title: string }[];
}

export function mapYelp(biz: YBiz[], term: string): Place[] {
  return biz
    .filter((b) => b.coordinates?.latitude != null && !b.is_closed)
    .map((b) => {
      const { category, kind } = categorizeYelp(b.categories?.map((c) => c.alias));
      return {
        key: `yelp:${b.id}`,
        name: b.name,
        category,
        kind: b.categories?.[0]?.title ?? kind,
        lat: b.coordinates!.latitude,
        lon: b.coordinates!.longitude,
        address: b.location?.display_address?.join(', '),
        phone: b.display_phone || undefined,
        ratings: b.rating ? [{ source: 'yelp' as const, rating: b.rating, count: b.review_count ?? 0, url: b.url }] : [],
        totalReviews: b.review_count ?? 0,
        photos: b.image_url ? [{ url: b.image_url, source: 'yelp' as const, attribution: 'Yelp' }] : [],
        reviews: [],
        match: { level: 'likely' as const, reasons: [`Yelp-Treffer für „${term}“`] },
        features: [],
        sourceIds: { yelp: b.id },
      };
    });
}

export const yelpProvider: Provider = {
  id: 'yelp',
  label: 'Yelp',
  note: 'Bewertungen und Fotos. Die Yelp Places API ist kostenpflichtig (Testzugang möglich); in Deutschland weniger Einträge.',
  unavailable: () => (env('YELP_API_KEY') ? undefined : 'kein API-Schlüssel (YELP_API_KEY)'),
  async search(intent, ctx) {
    const f = ctx.fetchImpl ?? fetch;
    const p = new URLSearchParams({
      term: intent.yelpTerm,
      latitude: String(ctx.lat),
      longitude: String(ctx.lon),
      radius: String(Math.min(Math.round(ctx.radiusM), 40000)),
      limit: '40',
      locale: 'de_DE',
      sort_by: 'best_match',
    });
    const res = await f(`https://api.yelp.com/v3/businesses/search?${p}`, {
      headers: { Authorization: `Bearer ${env('YELP_API_KEY')}`, Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`Yelp ${res.status}`);
    const json = (await res.json()) as { businesses?: YBiz[] };
    return mapYelp(json.businesses ?? [], intent.yelpTerm);
  },
};
