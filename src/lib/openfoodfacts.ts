import type { Intent } from '../../shared/intents';
import { chainCounts, offSearchUrl, type OffProduct } from '../../shared/openfoodfacts';

/** Open Food Facts braucht keinen Schlüssel. Ergebnis je Suchbegriff einen Tag im Speicher. */
const cache = new Map<string, { at: number; counts: Map<string, number> }>();
const DAY = 864e5;

export async function offChainCounts(intent: Intent, q: string): Promise<Map<string, number> | null> {
  const url = offSearchUrl(intent, q);
  if (!url) return null;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < DAY) return hit.counts;
  const r = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!r.ok) return null;
  const body = (await r.json().catch(() => null)) as { products?: OffProduct[] } | null;
  const counts = chainCounts(body?.products ?? []);
  cache.set(url, { at: Date.now(), counts });
  return counts;
}
