import type { Place } from './types';
import { categorizeText } from './categorize-text';

/** Tripadvisor Content API → Place. Tripadvisor verlangt Logo/Link neben den Bewertungen (`url`). */
export const TA_API = 'https://api.content.tripadvisor.com/api/v1';

export interface TaNearby {
  location_id: string;
  name: string;
}
export interface TaDetails {
  location_id: string;
  name: string;
  latitude?: string;
  longitude?: string;
  rating?: string;
  num_reviews?: string;
  web_url?: string;
  website?: string;
  phone?: string;
  address_obj?: { address_string?: string };
  category?: { localized_name?: string; name?: string };
  subcategory?: { localized_name?: string; name?: string }[];
  cuisine?: { localized_name?: string; name?: string }[];
  hours?: { weekday_text?: string[] };
}

export function mapTripadvisor(details: TaDetails[], term: string): Place[] {
  return details
    .filter((d) => d.latitude && d.longitude && d.name)
    .map((d) => {
      const names = [
        ...(d.subcategory ?? []).map((s) => s.localized_name ?? s.name ?? ''),
        d.category?.localized_name ?? d.category?.name ?? '',
        ...(d.cuisine ?? []).map((c) => c.localized_name ?? c.name ?? ''),
      ].filter(Boolean);
      const { category, kind } = categorizeText(names);
      const count = Number(d.num_reviews ?? 0);
      const cuisine = (d.cuisine ?? []).map((c) => c.localized_name ?? c.name ?? '').filter(Boolean);
      return {
        key: `tripadvisor:${d.location_id}`,
        name: d.name,
        category,
        kind,
        lat: Number(d.latitude),
        lon: Number(d.longitude),
        address: d.address_obj?.address_string,
        phone: d.phone,
        website: d.website,
        openingHours: d.hours?.weekday_text?.length ? { lines: d.hours.weekday_text } : undefined,
        ratings: d.rating ? [{ source: 'tripadvisor' as const, rating: Number(d.rating), count, url: d.web_url }] : [],
        totalReviews: count,
        photos: [],
        reviews: [],
        match: {
          level: 'likely' as const,
          reasons: [cuisine.length ? `Tripadvisor: ${cuisine.slice(0, 3).join(', ')}` : `Tripadvisor-Treffer für „${term}“`],
        },
        features: [],
        sourceIds: { tripadvisor: d.location_id },
      };
    });
}

