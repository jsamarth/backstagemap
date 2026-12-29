-- Per-date mandatory minimum, distinct from admission. Apply before deploying new scraper.
alter table public.events
  add column if not exists minimum_spend_required boolean not null default false,
  add column if not exists minimum_spend_amount numeric check (minimum_spend_amount > 0 and minimum_spend_amount <= 10000);
alter table public.events drop constraint if exists events_minimum_spend_consistent;
alter table public.events add constraint events_minimum_spend_consistent
  check (minimum_spend_amount is null or minimum_spend_required);
grant select (minimum_spend_required, minimum_spend_amount) on public.events to anon, authenticated;

-- Append only. Preserve security invoker policies and grants, including server-only descriptions.
create or replace view public.shows with (security_invoker = true) as
select
  e.id, e.venue_id, e.recurring_id, e.event_name, e.date, e.time_start, e.time_end, e.later_times, e.hidden_reason,
  case when e.recurring_id is null or 'artist' = any(e.own_details) then e.artist_name else r.artist_name end as artist_name,
  case when e.recurring_id is null or 'type'   = any(e.own_details) then e.event_type else r.event_type end as event_type,
  case when e.recurring_id is null or 'genres' = any(e.own_details) then e.genres else r.genres end as genres,
  case when e.recurring_id is null or 'price'  = any(e.own_details) then e.price_type else r.price_type end as price_type,
  case when e.recurring_id is null or 'price'  = any(e.own_details) then e.price_amount else r.price_amount end as price_amount,
  case when e.recurring_id is null or 'price'  = any(e.own_details) then e.price_confidence else r.price_confidence end as price_confidence,
  case when e.recurring_id is null or 'source' = any(e.own_details) then e.source_url else r.source_url end as source_url,
  e.minimum_spend_required, e.minimum_spend_amount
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
  case when e.recurring_id is null or 'source' = any(e.own_details) then e.source_url else r.source_url end as source_url,
  e.minimum_spend_required, e.minimum_spend_amount
from public.events e
left join public.recurring_events r on r.id = e.recurring_id;
