import { PROVIDERS } from '../lib/providers';
import { communityConfigured } from '../lib/community';

export default async () => {
  const sources = PROVIDERS.map((p) => ({ id: p.id, label: p.label, note: p.note, active: !p.unavailable(), reason: p.unavailable() }));
  sources.push({ id: 'community', label: 'Eigene Erfahrungen', note: 'Bewertungen, Texte und Fotos der App-Nutzer.', active: communityConfigured(), reason: communityConfigured() ? undefined : 'Supabase nicht konfiguriert' } as any);
  return new Response(JSON.stringify({ sources, refresh: 'Gespeicherte Suchen werden wöchentlich neu abgefragt.' }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' },
  });
};

export const config = { path: '/api/sources' };
