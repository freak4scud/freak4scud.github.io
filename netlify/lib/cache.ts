import { getStore } from '@netlify/blobs';

/** Search cache in Netlify Blobs (no extra service or secret key needed). */
export interface CacheEntry<T = unknown> {
  query: string;
  lat: number;
  lon: number;
  radius_m: number;
  payload: T;
  fetched_at: string;
  last_hit_at: string;
  hits: number;
}

function store() {
  try {
    return getStore({ name: 'bock-search-cache', consistency: 'eventual' });
  } catch {
    return null; // e.g. local dev without Netlify context
  }
}

const k = (key: string) => encodeURIComponent(key);

export const cache = {
  available: () => !!store(),
  async get<T>(key: string): Promise<CacheEntry<T> | null> {
    const s = store();
    if (!s) return null;
    return ((await s.get(k(key), { type: 'json' })) as CacheEntry<T> | null) ?? null;
  },
  async set(key: string, entry: CacheEntry): Promise<void> {
    await store()?.setJSON(k(key), entry);
  },
  async remove(key: string): Promise<void> {
    await store()?.delete(k(key));
  },
  async keys(): Promise<string[]> {
    const s = store();
    if (!s) return [];
    const { blobs } = await s.list();
    return blobs.map((b) => decodeURIComponent(b.key));
  },
};
