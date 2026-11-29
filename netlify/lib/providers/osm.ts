import type { Provider } from './types';
import { buildOverpassQuery, mapOsmElements, queryOverpass } from '../../../shared/overpass';
import { env } from '../env';

export { buildOverpassQuery, mapOsmElements };

export const osmProvider: Provider = {
  id: 'osm',
  label: 'OpenStreetMap',
  note: 'Kostenlos, offene Daten (ODbL). Orte, Öffnungszeiten, Ernährungsmerkmale. Keine Bewertungen.',
  unavailable: () => (env('OSM_DISABLED') ? 'deaktiviert' : undefined),
  async search(intent, ctx) {
    const custom = env('OVERPASS_URL');
    // Stay below Netlify's 10 s function limit; the browser retries without that limit if this fails.
    const elements = await queryOverpass(buildOverpassQuery(intent, ctx.lat, ctx.lon, ctx.radiusM, 8), {
      endpoints: custom ? [custom] : undefined,
      timeoutMs: 8500,
      fetchImpl: ctx.fetchImpl,
      headers: { 'User-Agent': 'HeuteHabIchBockAuf/0.1' },
    });
    return mapOsmElements(elements, intent);
  },
};
