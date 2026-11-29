import { PROVIDERS } from './providers';
import type { Provider, SearchContext } from './providers/types';
import { resolveIntent, type Intent } from '../../shared/intents';
import { mergeAll, finalize, combineRatings } from '../../shared/rank';
import { cellKey } from '../../shared/geo';
import type { Place, SearchResponse, SourceStatus } from '../../shared/types';
import { cache } from './cache';
import { communityRatings } from './community';

export const CACHE_DAYS = 7;

export interface RunResult {
  places: Place[];
  sources: SourceStatus[];
}

/** Query every available provider in parallel and merge the results into one list. */
export async function runProviders(intent: Intent, ctx: SearchContext, providers: Provider[] = PROVIDERS): Promise<RunResult> {
  const sources: SourceStatus[] = [];
  const lists: Place[][] = [];
  const active = providers.filter((p) => {
    const why = p.unavailable();
    if (why) sources.push({ id: p.id, ok: false, count: 0, skipped: why });
    return !why;
  });
  const settled = await Promise.allSettled(active.map((p) => p.search(intent, ctx)));
  settled.forEach((s, i) => {
    const p = active[i];
    if (s.status === 'fulfilled') {
      lists.push(s.value);
      sources.push({ id: p.id, ok: true, count: s.value.length });
    } else {
      sources.push({ id: p.id, ok: false, count: 0, error: String(s.reason?.message ?? s.reason).slice(0, 200) });
    }
  });
  const merged = mergeAll(lists).map((p) => confirmFromReviews(p, intent));
  return { places: merged, sources };
}

/** If a review mentions what the user is looking for, the match counts as confirmed. */
export function confirmFromReviews(p: Place, intent: Intent): Place {
  if (p.match.level === 'confirmed') return p;
  const terms = intent.synonyms.filter((s) => s.length >= 4).map((s) => s.toLowerCase());
  if (terms.some((t) => p.name.toLowerCase().includes(t))) {
    return { ...p, match: { level: 'confirmed', reasons: ['Suchbegriff im Namen', ...p.match.reasons] } };
  }
  const hit = p.reviews.find((r) => terms.some((t) => r.text.toLowerCase().includes(t)));
  if (!hit) return p;
  return { ...p, match: { level: 'confirmed', reasons: [`In Bewertungen erwähnt (${hit.source})`, ...p.match.reasons] } };
}

export function cacheKeyFor(intentId: string, lat: number, lon: number, radiusM: number) {
  return `${intentId}|${cellKey(lat, lon)}|${radiusM}`;
}

export async function search(opts: { q: string; lat: number; lon: number; radiusM: number; refresh?: boolean }): Promise<SearchResponse> {
  const intent = resolveIntent(opts.q);
  const key = cacheKeyFor(intent.id, opts.lat, opts.lon, opts.radiusM);
  let run: RunResult | undefined;
  let fetchedAt = new Date().toISOString();
  let cached = false;
  let entry = null as Awaited<ReturnType<typeof cache.get<RunResult>>>;

  try {
    entry = await cache.get<RunResult>(key);
  } catch (e) {
    console.warn('cache read failed', e);
  }
  if (entry && !opts.refresh && Date.now() - Date.parse(entry.fetched_at) < CACHE_DAYS * 86400_000) {
    run = entry.payload;
    fetchedAt = entry.fetched_at;
    cached = true;
  }

  const cLat = Number(opts.lat.toFixed(2));
  const cLon = Number(opts.lon.toFixed(2));
  const cRadius = opts.radiusM + 800; // covers the whole ~1 km grid cell
  if (!run) {
    // Cached searches are run from the grid-cell centre so the entry is valid for everybody in that cell.
    run = await runProviders(intent, { lat: cLat, lon: cLon, radiusM: cRadius });
  }
  if (run.sources.some((s) => s.ok)) {
    const now = new Date().toISOString();
    await cache
      .set(key, { query: opts.q, lat: cLat, lon: cLon, radius_m: cRadius, payload: run, fetched_at: fetchedAt, last_hit_at: now, hits: (entry?.hits ?? 0) + 1 })
      .catch((e) => console.warn('cache write failed', e));
  }

  let places = finalize(run.places, opts.lat, opts.lon, opts.radiusM);
  places = await attachCommunity(places).catch(() => places);

  return {
    query: opts.q,
    intent: { id: intent.id, label: intent.label, kind: intent.kind },
    center: { lat: opts.lat, lon: opts.lon },
    radiusM: opts.radiusM,
    fetchedAt,
    cached,
    sources: run.sources,
    places: places.slice(0, 120),
  };
}

/** Adds the app's own user ratings ("Erfahrungen") as an extra rating source. */
async function attachCommunity(places: Place[]): Promise<Place[]> {
  const byKey = await communityRatings(places.map((p) => p.key));
  if (!byKey.size) return places;
  return places.map((p) => {
    const r = byKey.get(p.key);
    if (!r) return p;
    const ratings = [...p.ratings, { source: 'community' as const, rating: r.avg, count: r.count }];
    return { ...p, ratings, combinedRating: combineRatings(ratings), totalReviews: p.totalReviews + r.count };
  });
}
