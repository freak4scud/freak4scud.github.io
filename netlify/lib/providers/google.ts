import type { Provider } from './types';
import type { Place } from '../../../shared/types';
import { categorizeGoogle } from '../../../shared/categories';
import type { Intent } from '../../../shared/intents';
import { env } from '../env';

const FIELDS = [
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

export function googleQueries(intent: Intent): string[] {
  const q = intent.googleQuery;
  if (intent.kind === 'diet') return [`${q} Restaurant`, `${q} Bäckerei`, `${q} Lebensmittel kaufen`];
  if (intent.kind === 'product' && ['guinness', 'bier', 'wein'].includes(intent.id)) return [`${q}`, `${q} kaufen`];
  return [q];
}

interface GPlace {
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

export function mapGooglePlaces(places: GPlace[], intent: Intent, queryUsed: string): Place[] {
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
          url: `/api/photo?name=${encodeURIComponent(p.name)}`,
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

export const googleProvider: Provider = {
  id: 'google',
  label: 'Google Places',
  note: 'Bewertungen, Fotos, bis zu 5 Rezensionen je Ort. Nach dem Freikontingent kostenpflichtig; Daten dürfen max. 30 Tage zwischengespeichert werden.',
  unavailable: () => (env('GOOGLE_PLACES_API_KEY') ? undefined : 'kein API-Schlüssel (GOOGLE_PLACES_API_KEY)'),
  async search(intent, ctx) {
    const f = ctx.fetchImpl ?? fetch;
    const key = env('GOOGLE_PLACES_API_KEY')!;
    const max = Number(env('GOOGLE_MAX_QUERIES') ?? 3);
    const queries = googleQueries(intent).slice(0, max);
    const results = await Promise.all(
      queries.map(async (textQuery) => {
        const res = await f('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELDS },
          body: JSON.stringify({
            textQuery,
            languageCode: 'de',
            pageSize: 20,
            locationBias: { circle: { center: { latitude: ctx.lat, longitude: ctx.lon }, radius: Math.min(ctx.radiusM, 50000) } },
          }),
        });
        if (!res.ok) throw new Error(`Google ${res.status}: ${(await res.text()).slice(0, 200)}`);
        const json = (await res.json()) as { places?: GPlace[] };
        return mapGooglePlaces(json.places ?? [], intent, textQuery);
      }),
    );
    const seen = new Set<string>();
    return results.flat().filter((p) => (seen.has(p.key) ? false : (seen.add(p.key), true)));
  },
};
