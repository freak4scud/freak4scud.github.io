import { env } from '../lib/env';

/** Proxies Google place photos so the API key never reaches the browser. */
export default async (req: Request) => {
  const name = new URL(req.url).searchParams.get('name') ?? '';
  const key = env('GOOGLE_PLACES_API_KEY');
  if (!key || !/^places\/[\w-]+\/photos\/[\w-]+$/.test(name)) return new Response('not found', { status: 404 });
  const r = await fetch(`https://places.googleapis.com/v1/${name}/media?maxWidthPx=800&skipHttpRedirect=true&key=${key}`);
  if (!r.ok) return new Response('photo error', { status: 502 });
  const { photoUri } = (await r.json()) as { photoUri?: string };
  if (!photoUri) return new Response('photo error', { status: 502 });
  return new Response(null, { status: 302, headers: { Location: photoUri, 'Cache-Control': 'public, max-age=86400' } });
};

export const config = { path: '/api/photo' };
