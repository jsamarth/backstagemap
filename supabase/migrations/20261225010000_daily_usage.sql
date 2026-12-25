-- Anonymous daily totals of visits by real people. A visit counts only after a real action
-- (see src/lib/humanVisits.ts), at most once per browser per New York day. A row holds totals
-- only: nothing about who visited is sent or stored.
--
-- To read the totals, run in the Supabase SQL editor:
--   select * from public.daily_usage order by day desc;

create table public.daily_usage (
  day                date primary key,
  human_visits       int not null default 0, -- visits with at least one action below
  moved_map          int not null default 0, -- of those visits, how many moved or zoomed the map
  used_filter        int not null default 0, -- ... changed a date, venue or other filter
  opened_show        int not null default 0, -- ... opened a show or venue
  opened_ticket_link int not null default 0  -- ... opened a show's source link
);

-- No policies: only the project's owner can read the totals, and only the function below adds to them.
alter table public.daily_usage enable row level security;
revoke all on public.daily_usage from anon, authenticated;

create function public.record_human_action(p_action text, p_new_visit boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_action is null or p_action not in ('map', 'filter', 'show', 'ticket') then
    raise exception 'unknown action' using errcode = '22023';
  end if;

  insert into public.daily_usage as d
    (day, human_visits, moved_map, used_filter, opened_show, opened_ticket_link)
  values (
    (now() at time zone 'America/New_York')::date,
    coalesce(p_new_visit, false)::int,
    (p_action = 'map')::int,
    (p_action = 'filter')::int,
    (p_action = 'show')::int,
    (p_action = 'ticket')::int
  )
  on conflict (day) do update set
    human_visits       = d.human_visits + excluded.human_visits,
    moved_map          = d.moved_map + excluded.moved_map,
    used_filter        = d.used_filter + excluded.used_filter,
    opened_show        = d.opened_show + excluded.opened_show,
    opened_ticket_link = d.opened_ticket_link + excluded.opened_ticket_link;
end;
$$;

revoke all on function public.record_human_action(text, boolean) from public;
grant execute on function public.record_human_action(text, boolean) to anon, authenticated;
