-- Counts how many new visitors come back within a week. The visitor's browser remembers the first day
-- it was counted (see src/lib/humanVisits.ts) and sends only how many days ago that was, once.
--
-- To read the totals, run in the Supabase SQL editor:
--   select day, human_visits, new_visitors, came_back_in_week from public.daily_usage order by day desc;
-- A day's came_back_in_week can still grow until 7 days have passed. Safe to run twice.

alter table public.daily_usage
  add column if not exists new_visitors      int not null default 0, -- browsers counted for the first time that day
  add column if not exists came_back_in_week int not null default 0; -- of those, how many returned 1 to 7 days later

create or replace function public.record_visitor(p_days_since_first int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'America/New_York')::date;
begin
  if p_days_since_first is null or p_days_since_first not between 0 and 7 then
    raise exception 'days must be 0 to 7' using errcode = '22023';
  end if;

  if p_days_since_first = 0 then
    insert into public.daily_usage as d (day, new_visitors) values (today, 1)
    on conflict (day) do update set new_visitors = d.new_visitors + 1;
  else
    update public.daily_usage set came_back_in_week = came_back_in_week + 1
    where day = today - p_days_since_first;
  end if;
end;
$$;

revoke all on function public.record_visitor(int) from public;
grant execute on function public.record_visitor(int) to anon, authenticated;
