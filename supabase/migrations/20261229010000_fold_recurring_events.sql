-- Turns the folding of recurring events on. The scraper calls fold_recurring_events() after each batch,
-- and skips it while this hasn't run.
--
-- Run this only after the site that reads the `shows` view is live: older code reads events directly and
-- would miss the details that move to recurring_events. Before going back to older code, run:
--   select public.unfold_recurring_events();
--   drop function public.fold_recurring_events(timestamptz);
-- Safe to run twice.

-- Stores what the dates of an event share once. Two or more dates of one name at one venue are one
-- event, whether it is every Tuesday or six nights in a row. The most common value among the coming
-- dates is the shared one, and a date that differs keeps its own, so no show changes. One exception:
-- an event has one genre, so a date takes the shared genre unless someone else plays that night.
-- Dates last read before p_parsed_since are left alone.
create or replace function public.fold_recurring_events(p_parsed_since timestamptz) returns jsonb
language plpgsql set search_path = ''
as $$
declare
  today date := (now() at time zone 'America/New_York')::date;
  changed int;
  removed int;
begin
  -- Nothing may write a date between reading its details and moving them. Reading goes on.
  lock table public.events in share row exclusive mode;

  drop table if exists pg_temp.fold_dates;
  create temp table fold_dates on commit drop as
  with dates as (
    select d.*, public.event_key(d.event_name) as name_key,
      jsonb_build_array(d.price_type, d.price_amount, d.price_confidence) as price
    from public.show_details d
    -- Recent dates count, so that a night listed one week at a time is still seen to repeat. Not older
    -- ones: last year's New Year's Eve party is another event.
    where d.date >= today - 60 and d.parsed_at >= p_parsed_since
  )
  select * from dates
  where (venue_id, name_key) in (
    select venue_id, name_key from dates group by 1, 2 having count(distinct date) > 1 and max(date) >= today
  );

  -- to_jsonb of a one-item array, because mode() skips nulls and "not known" can be the common answer.
  drop table if exists pg_temp.fold_events;
  create temp table fold_events on commit drop as
  select
    venue_id, name_key,
    mode() within group (order by event_name) as event_name,
    mode() within group (order by jsonb_build_array(artist_name)) ->> 0 as artist_name,
    mode() within group (order by jsonb_build_array(description)) ->> 0 as description,
    mode() within group (order by event_type) as event_type,
    coalesce(mode() within group (order by genres) filter (where genres <> '{}'), max(genres)) as genres,
    mode() within group (order by price) as price,
    mode() within group (order by jsonb_build_array(source_url)) ->> 0 as source_url
  from pg_temp.fold_dates
  where date >= today
  group by venue_id, name_key;

  insert into public.recurring_events as r
    (venue_id, name_key, event_name, artist_name, description, event_type, genres, price_type, price_amount, price_confidence, source_url)
  select venue_id, name_key, event_name, artist_name, description, event_type, genres,
    (price ->> 0)::public.price_type, (price ->> 1)::numeric, price ->> 2, source_url
  from pg_temp.fold_events
  on conflict (venue_id, name_key) do update set
    event_name = excluded.event_name, artist_name = excluded.artist_name, description = excluded.description,
    event_type = excluded.event_type, genres = excluded.genres, price_type = excluded.price_type,
    price_amount = excluded.price_amount, price_confidence = excluded.price_confidence,
    source_url = excluded.source_url, updated_at = now()
  where (r.event_name, r.artist_name, r.description, r.event_type, r.genres, r.price_type, r.price_amount, r.price_confidence, r.source_url)
    is distinct from
    (excluded.event_name, excluded.artist_name, excluded.description, excluded.event_type, excluded.genres, excluded.price_type,
     excluded.price_amount, excluded.price_confidence, excluded.source_url);

  with kept as (
    select d.*, r.id as event_id,
      array_remove(array[
        case when d.artist_name is distinct from r.artist_name then 'artist' end,
        case when d.description is distinct from r.description then 'description' end,
        case when d.event_type is distinct from r.event_type then 'type' end,
        case when d.artist_name is distinct from r.artist_name and d.genres is distinct from r.genres then 'genres' end,
        case when d.price is distinct from jsonb_build_array(r.price_type, r.price_amount, r.price_confidence) then 'price' end,
        case when d.source_url is distinct from r.source_url then 'source' end
      ], null) as own
    from pg_temp.fold_dates d
    join public.recurring_events r on r.venue_id = d.venue_id and r.name_key = d.name_key
  )
  update public.events e set
    recurring_id     = k.event_id,
    own_details      = k.own,
    artist_name      = case when 'artist' = any(k.own) then k.artist_name end,
    description      = case when 'description' = any(k.own) then k.description end,
    event_type       = case when 'type' = any(k.own) then k.event_type end,
    genres           = case when 'genres' = any(k.own) then k.genres end,
    price_type       = case when 'price' = any(k.own) then k.price_type end,
    price_amount     = case when 'price' = any(k.own) then k.price_amount end,
    price_confidence = case when 'price' = any(k.own) then k.price_confidence end,
    source_url       = case when 'source' = any(k.own) then k.source_url end
  from kept k
  where e.id = k.id and (e.recurring_id, e.own_details) is distinct from (k.event_id, k.own);
  get diagnostics changed = row_count;

  -- Events whose every date is gone from the listings.
  delete from public.recurring_events r where not exists (select 1 from public.events e where e.recurring_id = r.id);
  get diagnostics removed = row_count;

  return jsonb_build_object('events', (select count(*) from public.recurring_events), 'dates_changed', changed, 'events_removed', removed);
end;
$$;
revoke all on function public.fold_recurring_events(timestamptz) from public, anon, authenticated;
grant execute on function public.fold_recurring_events(timestamptz) to service_role;

-- Gives every date its full details back, as before.
create or replace function public.unfold_recurring_events() returns void
language plpgsql set search_path = ''
as $$
begin
  lock table public.events in share row exclusive mode;
  update public.events e set
    recurring_id = null, own_details = '{}',
    artist_name = d.artist_name, description = d.description, event_type = d.event_type, genres = d.genres,
    price_type = d.price_type, price_amount = d.price_amount, price_confidence = d.price_confidence, source_url = d.source_url
  from public.show_details d
  where d.id = e.id and e.recurring_id is not null;
  delete from public.recurring_events where true;
end;
$$;
revoke all on function public.unfold_recurring_events() from public, anon, authenticated;
grant execute on function public.unfold_recurring_events() to service_role;
