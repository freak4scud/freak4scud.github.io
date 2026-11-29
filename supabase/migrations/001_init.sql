-- Heute hab ich Bock auf! – Datenbank-Schema (Supabase / Postgres)
-- Läuft im gemeinsam genutzten Supabase-Projekt "Essensapp", daher alle Namen mit Präfix bock_

-- (Der Such-Cache liegt in Netlify Blobs, nicht in Supabase.)

-- 2) Persönliche Vorlieben (nur mit Login)
create table if not exists public.bock_preferences (
  user_id    uuid primary key references auth.users on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.bock_preferences enable row level security;
create policy "bock: eigene Vorlieben lesen"   on public.bock_preferences for select using (auth.uid() = user_id);
create policy "bock: eigene Vorlieben anlegen" on public.bock_preferences for insert with check (auth.uid() = user_id);
create policy "bock: eigene Vorlieben ändern"  on public.bock_preferences for update using (auth.uid() = user_id);
create policy "bock: eigene Vorlieben löschen" on public.bock_preferences for delete using (auth.uid() = user_id);

-- 3) Eigene Erfahrungen: Bewertung, Text, Foto
create table if not exists public.bock_experiences (
  id          uuid primary key default gen_random_uuid(),
  place_key   text not null,
  place_name  text not null,
  user_id     uuid not null references auth.users on delete cascade default auth.uid(),
  author_name text not null default 'Anonym',
  rating      smallint not null check (rating between 1 and 5),
  text        text not null default '' check (char_length(text) <= 2000),
  topic       text,             -- z. B. "Guinness", "Glutenfrei"
  photo_path  text,             -- Pfad im Storage-Bucket "bock-experience-photos"
  created_at  timestamptz not null default now()
);
create index if not exists bock_experiences_place_idx on public.bock_experiences (place_key);
alter table public.bock_experiences enable row level security;
create policy "bock: Erfahrungen sind öffentlich"   on public.bock_experiences for select using (true);
create policy "bock: eigene Erfahrung anlegen"      on public.bock_experiences for insert with check (auth.uid() = user_id);
create policy "bock: eigene Erfahrung löschen"      on public.bock_experiences for delete using (auth.uid() = user_id);

create or replace view public.bock_place_ratings with (security_invoker = true) as
  select place_key, round(avg(rating)::numeric, 2) as avg_rating, count(*)::int as review_count
  from public.bock_experiences group by place_key;

-- 4) Foto-Speicher (öffentlicher Bucket: Bilder per URL lesbar, ohne Auflisten)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bock-experience-photos', 'bock-experience-photos', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "bock: eigene Fotos hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'bock-experience-photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "bock: eigene Fotos löschen" on storage.objects for delete to authenticated
  using (bucket_id = 'bock-experience-photos' and (storage.foldername(name))[1] = auth.uid()::text);
