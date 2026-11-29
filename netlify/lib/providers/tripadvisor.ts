import type { Provider } from './types';
import type { Place } from '../../../shared/types';
import { env } from '../env';
import { categorizeText } from './categorize-text';

/**
 * Tripadvisor Content API: nearby search + details (rating, review count, link).
 * 5,000 calls/month free; one search costs 1 + up to TRIPADVISOR_MAX_DETAILS calls,
 * which is fine because results are cached and refreshed weekly.
 * Tripadvisor requires its logo/link next to its ratings, see `url`.
 */
const API = 'https://api.content.tripadvisor.com/api/v1';

interface TaNearby {
  location_id: string;
  name: string;
}
interface TaDetails {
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

export const tripadvisorProvider: Provider = {
  id: 'tripadvisor',
  label: 'Tripadvisor',
  note: 'Bewertungen und Anzahl der Rezensionen. 5.000 Abfragen pro Monat gratis; Ergebnisse werden wöchentlich zwischengespeichert.',
  unavailable: () => (env('TRIPADVISOR_API_KEY') ? undefined : 'kein API-Schlüssel (TRIPADVISOR_API_KEY)'),
  async search(intent, ctx) {
    const f = ctx.fetchImpl ?? fetch;
    const key = env('TRIPADVISOR_API_KEY')!;
    const max = Number(env('TRIPADVISOR_MAX_DETAILS') ?? 10);
    const km = Math.max(0.1, Math.min(ctx.radiusM / 1000, 25)).toFixed(1);
    const p = new URLSearchParams({ key, latLong: `${ctx.lat},${ctx.lon}`, radius: km, radiusUnit: 'km', language: 'de', searchQuery: intent.yelpTerm });
    // searchQuery is supported by location/search; nearby_search ignores it, so try the text search first.
    let res = await f(`${API}/location/search?${p}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
    if (!res.ok) {
      p.delete('searchQuery');
      res = await f(`${API}/location/nearby_search?${p}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
    }
    if (!res.ok) throw new Error(`Tripadvisor ${res.status}`);
    const list = ((await res.json()) as { data?: TaNearby[] }).data ?? [];
    const details = await Promise.all(
      list.slice(0, max).map(async (l) => {
        const r = await f(`${API}/location/${encodeURIComponent(l.location_id)}/details?key=${encodeURIComponent(key)}&language=de&currency=EUR`, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(6000),
        }).catch(() => null);
        return r?.ok ? ((await r.json()) as TaDetails) : null;
      }),
    );
    return mapTripadvisor(details.filter((d): d is TaDetails => !!d), intent.yelpTerm);
  },
};
