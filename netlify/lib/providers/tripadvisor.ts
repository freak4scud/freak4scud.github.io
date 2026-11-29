import type { Provider } from './types';
import { env } from '../env';
import { TA_API as API, mapTripadvisor, type TaDetails, type TaNearby } from '../../../shared/tripadvisor';

export { mapTripadvisor };

// Tripadvisor-Schlüssel sind auf eine Domain beschränkt; die Prüfung läuft über den Referer.
const TA_HEADERS = { accept: 'application/json', referer: (env('TRIPADVISOR_REFERER') ?? env('URL') ?? 'https://freak4scud.github.io') + '/' };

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
    let res = await f(`${API}/location/search?${p}`, { headers: TA_HEADERS, signal: AbortSignal.timeout(6000) });
    if (!res.ok) {
      p.delete('searchQuery');
      res = await f(`${API}/location/nearby_search?${p}`, { headers: TA_HEADERS, signal: AbortSignal.timeout(6000) });
    }
    if (!res.ok) throw new Error(`Tripadvisor ${res.status}`);
    const list = ((await res.json()) as { data?: TaNearby[] }).data ?? [];
    const details = await Promise.all(
      list.slice(0, max).map(async (l) => {
        const r = await f(`${API}/location/${encodeURIComponent(l.location_id)}/details?key=${encodeURIComponent(key)}&language=de&currency=EUR`, {
          headers: TA_HEADERS,
          signal: AbortSignal.timeout(6000),
        }).catch(() => null);
        return r?.ok ? ((await r.json()) as TaDetails) : null;
      }),
    );
    return mapTripadvisor(details.filter((d): d is TaDetails => !!d), intent.yelpTerm);
  },
};
