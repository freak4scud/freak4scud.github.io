import { env } from './env';

/** Reads the public, aggregated user ratings (bock_place_ratings) with the publishable key. */
export async function communityRatings(keys: string[]): Promise<Map<string, { avg: number; count: number }>> {
  const url = env('SUPABASE_URL') ?? env('VITE_SUPABASE_URL');
  const anon = env('SUPABASE_ANON_KEY') ?? env('VITE_SUPABASE_ANON_KEY');
  const out = new Map<string, { avg: number; count: number }>();
  if (!url || !anon || !keys.length) return out;
  const list = keys.map((x) => `"${x.replace(/"/g, '')}"`).join(',');
  const r = await fetch(`${url}/rest/v1/bock_place_ratings?place_key=in.(${encodeURIComponent(list)})`, {
    headers: { apikey: anon, Authorization: `Bearer ${anon}` },
  });
  if (!r.ok) return out;
  for (const row of (await r.json()) as { place_key: string; avg_rating: number; review_count: number }[]) {
    out.set(row.place_key, { avg: Number(row.avg_rating), count: row.review_count });
  }
  return out;
}

export const communityConfigured = () => !!((env('SUPABASE_URL') ?? env('VITE_SUPABASE_URL')) && (env('SUPABASE_ANON_KEY') ?? env('VITE_SUPABASE_ANON_KEY')));
