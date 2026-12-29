-- Counts errors that broke the site in a visitor's browser (see src/lib/browserErrors.ts), so the daily
-- health check can say so. Holds nothing about who the visitor was, and rows leave after 30 days.
--
-- To read them, run in the Supabase SQL editor:
--   select * from public.browser_errors order by hour desc;
-- Safe to run twice.

create table if not exists public.browser_errors (
  hour    timestamptz not null,
  message text not null,
  place   text not null,           -- the script, line and column, such as app-abc123.js:1:234
  page    text not null,           -- the kind of page, such as /event
  times   int  not null default 1, -- page loads that reported it in that hour
  primary key (hour, message, place, page)
);

-- No policies: only the server reads the table, and only the function below adds to it.
alter table public.browser_errors enable row level security;
revoke all on public.browser_errors from anon, authenticated;
grant select on public.browser_errors to service_role;

create or replace function public.record_browser_error(p_message text, p_place text, p_page text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  this_hour timestamptz := date_trunc('hour', now());
begin
  if coalesce(p_message, '') = '' or char_length(p_message) > 200
    or p_place is null or char_length(p_place) > 100
    or p_page is null or char_length(p_page) > 50 then
    raise exception 'sizes' using errcode = '22023';
  end if;

  -- One person can't fill the table: past 50 different errors in an hour, new ones are ignored.
  if (select count(*) from public.browser_errors where hour = this_hour) >= 50 then
    update public.browser_errors set times = least(times + 1, 10000)
    where hour = this_hour and message = p_message and place = p_place and page = p_page;
    return;
  end if;

  insert into public.browser_errors as e (hour, message, place, page)
  values (this_hour, p_message, p_place, p_page)
  on conflict (hour, message, place, page) do update set times = least(e.times + 1, 10000);

  delete from public.browser_errors where hour < now() - interval '30 days';
end;
$$;

revoke all on function public.record_browser_error(text, text, text) from public;
grant execute on function public.record_browser_error(text, text, text) to anon, authenticated;
