import type { CategoryId, Place } from './types';
import type { Intent } from './intents';

/** One result of the Apify actor compass/crawler-google-places, as our Supabase function returns it. */
export interface ApifyPlace {
  placeId?: string;
  title: string;
  categoryName?: string;
  categories?: string[];
  address?: string;
  location: { lat: number; lng: number };
  totalScore?: number;
  reviewsCount?: number;
  url?: string;
  website?: string;
  phone?: string;
  imageUrl?: string;
  openingHours?: { day: string; hours: string }[];
  permanentlyClosed?: boolean;
  temporarilyClosed?: boolean;
}

const RULES: [RegExp, CategoryId][] = [
  [/kneipe|pub|bar\b|bars\b|cocktail|bier|brauerei|brauhaus|club|weinstube|lounge/i, 'kneipen'],
  [/café|cafe|kaffee|bäckerei|konditorei|eis|patisserie|backwaren|frühstück/i, 'cafes'],
  [/supermarkt|markt|laden|geschäft|shop|kiosk|lebensmittel|getränke|handel|reformhaus|drogerie|feinkost|metzgerei/i, 'einkaufen'],
  [/restaurant|imbiss|takeaway|fast-food|fish|grill|pizz|döner|burger|küche|bistro|snack|pommes|fritten|steak|sushi|essen/i, 'restaurants'],
];

export function categorizeApify(names: string[]): CategoryId {
  for (const n of names) for (const [re, c] of RULES) if (re.test(n)) return c;
  return 'sonstiges';
}

export function mapApifyPlaces(items: ApifyPlace[], _intent: Intent, queryUsed: string): Place[] {
  return items
    .filter((it) => it.location && it.title && !it.permanentlyClosed)
    .map((it) => {
      const names = [it.categoryName ?? '', ...(it.categories ?? [])].filter(Boolean);
      const id = it.placeId ?? `${it.location.lat},${it.location.lng}`;
      return {
        key: `google:${id}`,
        name: it.title,
        category: categorizeApify(names),
        kind: it.categoryName,
        lat: it.location.lat,
        lon: it.location.lng,
        address: it.address,
        phone: it.phone,
        website: it.website,
        openingHours: it.openingHours?.length ? { lines: it.openingHours.map((h) => `${h.day}: ${h.hours}`) } : undefined,
        ratings: it.totalScore ? [{ source: 'google' as const, rating: it.totalScore, count: it.reviewsCount ?? 0, url: it.url }] : [],
        totalReviews: it.reviewsCount ?? 0,
        photos: it.imageUrl ? [{ url: it.imageUrl, source: 'google' as const, attribution: 'Google Maps' }] : [],
        reviews: [],
        match: {
          level: 'likely' as const,
          reasons: [`Google-Maps-Treffer für „${queryUsed}“${it.temporarilyClosed ? ' (vorübergehend geschlossen)' : ''}`],
        },
        features: [],
        sourceIds: { google: id },
      };
    });
}
