import type { Provider } from './types';
import { env } from '../env';
import { GOOGLE_FIELDS as FIELDS, googleQueries, mapGooglePlaces, type GPlace } from '../../../shared/google';

export { googleQueries, mapGooglePlaces };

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
