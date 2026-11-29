import { search } from '../lib/search';
import { MIN_RADIUS, MAX_RADIUS } from '../../shared/radius';

export default async (req: Request) => {
  const u = new URL(req.url);
  const q = (u.searchParams.get('q') ?? '').trim();
  const lat = Number(u.searchParams.get('lat'));
  const lon = Number(u.searchParams.get('lon'));
  const radiusM = Math.round(Math.min(Math.max(Number(u.searchParams.get('radius') ?? 2000) || 2000, MIN_RADIUS), MAX_RADIUS));
  if (!q || q.length > 60) return json({ error: 'Bitte einen Suchbegriff (max. 60 Zeichen) angeben.' }, 400);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return json({ error: 'Ungültiger Standort.' }, 400);
  try {
    const result = await search({ q, lat, lon, radiusM, refresh: u.searchParams.get('refresh') === '1' });
    return json(result, 200, { 'Cache-Control': 'public, max-age=300' });
  } catch (e: any) {
    console.error(e);
    return json({ error: e?.message ?? 'Suche fehlgeschlagen' }, 500);
  }
};

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', ...headers } });
}

export const config = { path: '/api/search' };
