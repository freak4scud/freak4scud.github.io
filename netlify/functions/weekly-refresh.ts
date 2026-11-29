import { cache } from '../lib/cache';
import { runProviders } from '../lib/search';
import { resolveIntent } from '../../shared/intents';

const DAY = 86400_000;

/**
 * Runs once a week: re-queries every cached search used in the last 60 days, so ratings,
 * opening hours and new places stay current. Unused entries are deleted (Google allows max. 30 days caching).
 */
export default async () => {
  const limit = Number(process.env.REFRESH_LIMIT ?? 200);
  let ok = 0, removed = 0, seen = 0;
  for (const key of await cache.keys()) {
    const e = await cache.get(key).catch(() => null);
    if (!e) continue;
    const age = Date.now() - Date.parse(e.fetched_at);
    const idle = Date.now() - Date.parse(e.last_hit_at);
    if (idle > 60 * DAY || (age > 30 * DAY && idle > 6 * DAY)) {
      await cache.remove(key);
      removed++;
      continue;
    }
    if (age < 6 * DAY || seen >= limit) continue;
    seen++;
    try {
      const run = await runProviders(resolveIntent(e.query), { lat: e.lat, lon: e.lon, radiusM: e.radius_m });
      if (run.sources.some((s) => s.ok)) {
        await cache.set(key, { ...e, payload: run, fetched_at: new Date().toISOString() });
        ok++;
      }
    } catch (err) {
      console.warn('refresh failed', key, err);
    }
  }
  console.log(`weekly refresh: ${ok} aktualisiert, ${removed} gelöscht`);
  return new Response(`ok ${ok}`);
};

export const config = { schedule: '@weekly' };
