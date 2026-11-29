-- Zwischenspeicher für die Supabase-Funktion bock-tripadvisor (7 Tage, nur Service-Role liest/schreibt).
create table if not exists public.bock_tripadvisor_cache (
  key text primary key,
  details jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.bock_tripadvisor_cache enable row level security;
create index if not exists bock_tripadvisor_cache_created_idx on public.bock_tripadvisor_cache (created_at);
