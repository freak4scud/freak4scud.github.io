import type { Provider } from './types';
import type { Place } from '../../../shared/types';
import { env } from '../env';
import { categorizeText } from './categorize-text';

/**
 * Foursquare Places API (places-api.foursquare.com, version 2025-06-17).
 * Rating is 0–10 → converted to 0–5. Tips are short user reviews.
 * Free starter credit; "Premium" fields (rating, stats, tips, photos) cost per call.
 */
const BASE = 'https://places-api.foursquare.com/places/search';
const FIELDS = 'fsq_place_id,name,latitude,longitude,location,categories,rating,stats,photos,tips,website,tel,link';

interface FsqPlace {
  fsq_place_id?: string;
  fsq_id?: string;
  name: string;
  latitude?: number;
  longitude?: number;
  geocodes?: { main?: { latitude: number; longitude: number } };
  location?: { formatted_address?: string };
  categories?: { name: string }[];
  rating?: number;
  stats?: { total_ratings?: number; total_tips?: number };
  photos?: { prefix: string; suffix: string }[];
  tips?: { text: string; created_at?: string }[];
  website?: string;
  tel?: string;
  closed_bucket?: string;
}

export function mapFoursquare(results: FsqPlace[], term: string): Place[] {
  return results
    .map((r) => ({ ...r, lat: r.latitude ?? r.geocodes?.main?.latitude, lon: r.longitude ?? r.geocodes?.main?.longitude }))
    .filter((r) => r.lat != null && r.lon != null && r.name)
    .map((r) => {
      const id = r.fsq_place_id ?? r.fsq_id ?? r.name;
      const { category, kind } = categorizeText((r.categories ?? []).map((c) => c.name));
      const count = r.stats?.total_ratings ?? r.stats?.total_tips ?? 0;
      return {
        key: `foursquare:${id}`,
        name: r.name,
        category,
        kind,
        lat: r.lat!,
        lon: r.lon!,
        address: r.location?.formatted_address,
        phone: r.tel,
        website: r.website,
        ratings: r.rating ? [{ source: 'foursquare' as const, rating: Math.round((r.rating / 2) * 10) / 10, count: Math.max(count, 1), url: `https://foursquare.com/v/${id}` }] : [],
        totalReviews: count,
        photos: (r.photos ?? []).slice(0, 4).map((p) => ({ url: `${p.prefix}original${p.suffix}`, source: 'foursquare' as const, attribution: 'Foursquare' })),
        reviews: (r.tips ?? []).slice(0, 5).map((t) => ({ source: 'foursquare' as const, author: 'Foursquare-Nutzer', text: t.text, time: t.created_at?.slice(0, 10) })),
        match: { level: 'likely' as const, reasons: [`Foursquare-Treffer für „${term}“`] },
        features: [],
        sourceIds: { foursquare: id },
      };
    });
}

export const foursquareProvider: Provider = {
  id: 'foursquare',
  label: 'Foursquare',
  note: 'Bewertungen (0–10, umgerechnet), Tipps und Fotos. Startguthaben gratis, danach Kosten pro Abfrage.',
  unavailable: () => (env('FOURSQUARE_API_KEY') ? undefined : 'kein API-Schlüssel (FOURSQUARE_API_KEY)'),
  async search(intent, ctx) {
    const f = ctx.fetchImpl ?? fetch;
    const p = new URLSearchParams({
      query: intent.yelpTerm,
      ll: `${ctx.lat},${ctx.lon}`,
      radius: String(Math.min(Math.round(ctx.radiusM), 100000)),
      limit: '50',
      fields: FIELDS,
    });
    const res = await f(`${BASE}?${p}`, {
      headers: { Authorization: `Bearer ${env('FOURSQUARE_API_KEY')}`, 'X-Places-Api-Version': '2025-06-17', Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Foursquare ${res.status}`);
    const json = (await res.json()) as { results?: FsqPlace[] };
    return mapFoursquare(json.results ?? [], intent.yelpTerm);
  },
};
