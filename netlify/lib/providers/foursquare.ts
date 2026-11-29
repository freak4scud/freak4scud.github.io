import type { Provider } from './types';
import { env } from '../env';
import { FSQ_BASE as BASE, FSQ_FIELDS as FIELDS, FSQ_VERSION, mapFoursquare, type FsqPlace } from '../../../shared/foursquare';

export { mapFoursquare };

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
      headers: { Authorization: `Bearer ${env('FOURSQUARE_API_KEY')}`, 'X-Places-Api-Version': FSQ_VERSION, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Foursquare ${res.status}`);
    const json = (await res.json()) as { results?: FsqPlace[] };
    return mapFoursquare(json.results ?? [], intent.yelpTerm);
  },
};
