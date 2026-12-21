-- Performers: who plays each show, with links to their music pages.
-- Filled by the /api/cron/performers job (service role). The site only reads.

create table if not exists public.performers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- Lowercased, accent-free, punctuation-free form of the name. One row per name.
  name_key text not null unique,
  -- musician: some source confirms they make music
  -- not_musician: clear evidence they do something else (e.g. a stand-up comedian)
  -- unknown: nothing found either way (most small local acts)
  kind text not null default 'unknown' check (kind in ('musician', 'not_musician', 'unknown')),
  description text,
  evidence text,
  spotify_url text,
  wikipedia_url text,
  bandcamp_url text,
  youtube_url text,
  apple_music_url text,
  soundcloud_url text,
  website_url text,
  musicbrainz_id text,
  wikidata_id text,
  spotify_id text,
  checked_at timestamptz,
  spotify_checked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.event_performers (
  event_id uuid not null references public.events(id) on delete cascade,
  performer_id uuid not null references public.performers(id) on delete cascade,
  position smallint not null default 0,
  primary key (event_id, performer_id)
);

create index if not exists event_performers_performer_idx on public.event_performers (performer_id);

-- When the performer job last looked at an event, and why an event is hidden
-- (null = shown). Hidden rows are kept so a re-scrape doesn't bring them back.
alter table public.events add column if not exists performers_checked_at timestamptz;
alter table public.events add column if not exists hidden_reason text;

alter table public.performers enable row level security;
alter table public.event_performers enable row level security;

drop policy if exists "Performers are public" on public.performers;
create policy "Performers are public" on public.performers for select using (true);

drop policy if exists "Event performers are public" on public.event_performers;
create policy "Event performers are public" on public.event_performers for select using (true);
