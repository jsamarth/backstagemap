-- What the dates of one recurring event have in common is stored once, in recurring_events. Each date
-- keeps its row in events, with the id that saved shows, votes and shared links use.
--
-- This only adds, and changes no show: until 20261229010000_fold_recurring_events.sql runs, no date is
-- linked and the site that is live before this keeps working. Run it before the code that reads `shows`
-- goes live. Safe to run twice.

create table if not exists public.recurring_events (
  id               uuid primary key default gen_random_uuid(),
  venue_id         uuid not null references public.venues(id) on delete cascade,
  -- From event_key() below. One venue's shows with the same name are one event.
  name_key         text not null,
  event_name       text not null,
  artist_name      text,
  description      text,
  event_type       public.event_type,
  genres           text[],
  price_type       public.price_type,
  price_amount     numeric,
  price_confidence text check (price_confidence in ('high', 'medium')),
  source_url       text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (venue_id, name_key)
);

-- An event with dates can't be deleted, because its dates would lose their details. Deleting a venue
-- deletes both, so the check waits until the end.
alter table public.events
  add column if not exists recurring_id uuid references public.recurring_events(id) deferrable initially deferred,
  -- The details this date doesn't share with the event's other dates, such as {price} for a night that
  -- costs more: artist, description, type, genres, price, source. The scraper writes all of them, and
  -- fold_recurring_events() then takes out what is shared.
  add column if not exists own_details text[] not null default '{}';

create index if not exists events_recurring_idx on public.events (recurring_id) where recurring_id is not null;

alter table public.events alter column event_type drop not null;
alter table public.events drop constraint if exists events_has_type;
alter table public.events add constraint events_has_type check (event_type is not null or recurring_id is not null);

-- The same as normalizeName() in api/_lib/scrapeRules.ts, except that a name without Latin letters keeps itself.
create or replace function public.event_key(p_name text) returns text
language sql immutable set search_path = ''
as $$
  select coalesce(
    nullif(trim(regexp_replace(lower(regexp_replace(normalize(p_name, NFKD), '[\u0300-\u036f]', '', 'g')), '[^a-z0-9]+', ' ', 'g')), ''),
    lower(trim(p_name))
  );
$$;

-- ── Reading ──────────────────────────────────────────────────────────────────
-- Both views give every date with its full details, wherever they are stored. Read shows from these,
-- not from events. `shows` is for visitors, `show_details` for the server only: it has the
-- descriptions, which can be the venue's own text.

create or replace view public.shows with (security_invoker = true) as
select
  e.id, e.venue_id, e.recurring_id, e.event_name, e.date, e.time_start, e.time_end, e.later_times, e.hidden_reason,
  case when e.recurring_id is null or 'artist' = any(e.own_details) then e.artist_name else r.artist_name end as artist_name,
  case when e.recurring_id is null or 'type'   = any(e.own_details) then e.event_type else r.event_type end as event_type,
  case when e.recurring_id is null or 'genres' = any(e.own_details) then e.genres else r.genres end as genres,
  case when e.recurring_id is null or 'price'  = any(e.own_details) then e.price_type else r.price_type end as price_type,
  case when e.recurring_id is null or 'price'  = any(e.own_details) then e.price_amount else r.price_amount end as price_amount,
  case when e.recurring_id is null or 'price'  = any(e.own_details) then e.price_confidence else r.price_confidence end as price_confidence,
  case when e.recurring_id is null or 'source' = any(e.own_details) then e.source_url else r.source_url end as source_url
from public.events e
left join public.recurring_events r on r.id = e.recurring_id;

create or replace view public.show_details with (security_invoker = true) as
select
  e.id, e.venue_id, e.recurring_id, e.own_details, e.event_name, e.date, e.time_start, e.time_end, e.later_times, e.hidden_reason,
  e.parsed_at, e.created_at, e.performers_checked_at, e.price_checked_at,
  case when e.recurring_id is null or 'artist' = any(e.own_details) then e.artist_name else r.artist_name end as artist_name,
  case when e.recurring_id is null or 'description' = any(e.own_details) then e.description else r.description end as description,
  case when e.recurring_id is null or 'type'   = any(e.own_details) then e.event_type else r.event_type end as event_type,
  case when e.recurring_id is null or 'genres' = any(e.own_details) then e.genres else r.genres end as genres,
  case when e.recurring_id is null or 'price'  = any(e.own_details) then e.price_type else r.price_type end as price_type,
  case when e.recurring_id is null or 'price'  = any(e.own_details) then e.price_amount else r.price_amount end as price_amount,
  case when e.recurring_id is null or 'price'  = any(e.own_details) then e.price_confidence else r.price_confidence end as price_confidence,
  case when e.recurring_id is null or 'source' = any(e.own_details) then e.source_url else r.source_url end as source_url
from public.events e
left join public.recurring_events r on r.id = e.recurring_id;

-- ── Who may read what ────────────────────────────────────────────────────────

alter table public.recurring_events enable row level security;
revoke all on public.recurring_events, public.shows, public.show_details from anon, authenticated;
grant all on public.recurring_events to service_role;
grant select on public.shows, public.show_details to service_role;

grant select (recurring_id, own_details) on public.events to anon, authenticated;
grant select on public.shows to anon, authenticated;
grant select (id, venue_id, event_name, artist_name, event_type, genres, price_type, price_amount, price_confidence, source_url)
  on public.recurring_events to anon, authenticated;

-- Events has the rule that an account is needed past tonight. This follows it: an event can be read by
-- whoever can read one of its dates.
drop policy if exists "Recurring events are readable with their dates" on public.recurring_events;
create policy "Recurring events are readable with their dates" on public.recurring_events
  for select to anon, authenticated
  using (exists (select 1 from public.events e where e.recurring_id = recurring_events.id));

-- ── Writing genres ───────────────────────────────────────────────────────────

-- Sets the genre of these dates where it is stored: on the event they share, or on the date.
create or replace function public.set_genres(p_ids uuid[], p_genres text[]) returns void
language sql set search_path = ''
as $$
  update public.recurring_events r set genres = p_genres, updated_at = now()
  where r.genres is distinct from p_genres
    and r.id in (select e.recurring_id from public.events e where e.id = any(p_ids) and not 'genres' = any(e.own_details));
  update public.events e set genres = p_genres
  where e.id = any(p_ids) and (e.recurring_id is null or 'genres' = any(e.own_details));
$$;
revoke all on function public.set_genres(uuid[], text[]) from public, anon, authenticated;
grant execute on function public.set_genres(uuid[], text[]) to service_role;
