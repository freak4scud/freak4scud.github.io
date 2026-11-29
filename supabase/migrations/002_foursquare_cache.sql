-- Zwischenspeicher für die Supabase-Funktion bock-foursquare (7 Tage, nur Service-Role liest/schreibt).
create table if not exists public.bock_foursquare_cache (
  key text primary key,
  results jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.bock_foursquare_cache enable row level security;
create index if not exists bock_foursquare_cache_created_idx on public.bock_foursquare_cache (created_at);
