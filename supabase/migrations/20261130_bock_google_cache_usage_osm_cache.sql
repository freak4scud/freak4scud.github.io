create table if not exists public.bock_google_cache (key text primary key, places jsonb not null, created_at timestamptz not null default now());
create table if not exists public.bock_google_usage (month text primary key, calls int not null default 0);
create table if not exists public.bock_osm_cache (key text primary key, elements jsonb not null, created_at timestamptz not null default now());
alter table public.bock_google_cache enable row level security;
alter table public.bock_google_usage enable row level security;
alter table public.bock_osm_cache enable row level security;
-- Zähler atomar erhöhen, nur solange der Monatsdeckel nicht erreicht ist. Nur für die Edge Function (service role).
create or replace function public.bock_google_take(n int, cap int) returns boolean
language plpgsql security definer set search_path = public as $$
declare m text := to_char(now() at time zone 'Europe/Berlin', 'YYYY-MM'); c int;
begin
  insert into bock_google_usage(month, calls) values (m, 0) on conflict (month) do nothing;
  update bock_google_usage set calls = calls + n where month = m and calls + n <= cap returning calls into c;
  return c is not null;
end $$;
revoke all on function public.bock_google_take(int, int) from public, anon, authenticated;
