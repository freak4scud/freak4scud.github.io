import type { Place } from './types';
import { categorizeGoogle } from './categories';
import type { Intent } from './intents';

/** Text searches sent to Google for one intent (run in parallel). */
export function googleQueries(intent: Intent): string[] {
  const q = intent.googleQuery;
  if (intent.kind === 'diet') return [`${q} Restaurant`, `${q} Bäckerei`, `${q} Lebensmittel kaufen`];
  if (intent.kind === 'product' && ['guinness', 'bier', 'wein'].includes(intent.id)) return [`${q}`, `${q} kaufen`];
  return [q];
}


export const GOOGLE_FIELDS = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.location',
  'places.rating',
  'places.userRatingCount',
  'places.types',
  'places.primaryType',
  'places.primaryTypeDisplayName',
  'places.regularOpeningHours.weekdayDescriptions',
  'places.currentOpeningHours.openNow',
  'places.photos',
  'places.reviews',
  'places.googleMapsUri',
  'places.websiteUri',
  'places.nationalPhoneNumber',
  'places.businessStatus',
].join(',');

export interface GPlace {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  rating?: number;
  userRatingCount?: number;
  types?: string[];
  primaryType?: string;
  primaryTypeDisplayName?: { text: string };
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  currentOpeningHours?: { openNow?: boolean };
  photos?: { name: string; authorAttributions?: { displayName?: string }[] }[];
  reviews?: { rating?: number; text?: { text: string }; originalText?: { text: string }; authorAttribution?: { displayName?: string }; relativePublishTimeDescription?: string; publishTime?: string }[];
  googleMapsUri?: string;
  websiteUri?: string;
  nationalPhoneNumber?: string;
  businessStatus?: string;
}

/** photoUrl turns a Places photo name into an image URL (server proxy or direct with a browser key). */
export function mapGooglePlaces(
  places: GPlace[],
  intent: Intent,
  queryUsed: string,
  photoUrl: (name: string) => string = (n) => `/api/photo?name=${encodeURIComponent(n)}`,
): Place[] {
  return places
    .filter((g) => g.location && g.displayName?.text && g.businessStatus !== 'CLOSED_PERMANENTLY')
    .map((g) => {
      const { category, kind } = categorizeGoogle(g.types, g.primaryType);
      return {
        key: `google:${g.id}`,
        name: g.displayName!.text,
        category,
        kind: g.primaryTypeDisplayName?.text ?? kind,
        lat: g.location!.latitude,
        lon: g.location!.longitude,
        address: g.formattedAddress,
        phone: g.nationalPhoneNumber,
        website: g.websiteUri,
        openingHours: {
          lines: g.regularOpeningHours?.weekdayDescriptions,
          openNow: g.currentOpeningHours?.openNow,
        },
        ratings: g.rating ? [{ source: 'google' as const, rating: g.rating, count: g.userRatingCount ?? 0, url: g.googleMapsUri }] : [],
        totalReviews: g.userRatingCount ?? 0,
        photos: (g.photos ?? []).slice(0, 6).map((p) => ({
          url: photoUrl(p.name),
          source: 'google' as const,
          attribution: p.authorAttributions?.[0]?.displayName ? `Foto: ${p.authorAttributions[0].displayName} (Google)` : 'Google',
        })),
        reviews: (g.reviews ?? []).map((r) => ({
          source: 'google' as const,
          author: r.authorAttribution?.displayName ?? 'Google-Nutzer',
          rating: r.rating,
          text: r.text?.text ?? r.originalText?.text ?? '',
          time: r.relativePublishTimeDescription ?? r.publishTime,
        })),
        match: { level: 'likely' as const, reasons: [`Google-Treffer für „${queryUsed}“`] },
        features: [],
        sourceIds: { google: g.id },
      };
    });
}

