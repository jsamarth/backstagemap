-- Facts that make shows easier to choose. Everything here only adds: no show is changed, and
-- the site that is live before this runs keeps working after it.

-- No price type now means the venue's page doesn't state a price. Before, one was guessed.
alter table public.events alter column price_type drop not null;
alter table public.events alter column price_type drop default;

-- Kinds of music the listing, the performer or the venue is known for, such as {jazz,latin}.
alter table public.events add column if not exists genres text[];

-- Start times of later sets of the same show that day, as HH:MM. time_start stays the first set.
alter table public.events add column if not exists later_times text[];

-- Visitors may read only the columns they are granted (see 20261225000000_hide_event_descriptions).
grant select (genres, later_times) on public.events to anon, authenticated;
