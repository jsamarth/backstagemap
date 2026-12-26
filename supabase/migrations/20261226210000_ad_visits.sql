-- Anonymous daily totals of visits that came from an ad (see startAdVisit in src/lib/humanVisits.ts).
-- They need no cookies, so they also cover people who turn Google Analytics down.
--
-- To read the totals, run in the Supabase SQL editor:
--   select * from public.ad_visits order by day desc, campaign;
-- Safe to run twice.

create table if not exists public.ad_visits (
  day                date not null,
  campaign           text not null,          -- the ad's utm_campaign, or 'other' for one not listed below
  arrived            int not null default 0, -- visits that started from an ad
  stayed_30s         int not null default 0, -- of those, how many had the site in view for 30 seconds
  stayed_2m          int not null default 0, -- ... for 2 minutes
  opened_show        int not null default 0, -- ... opened a show or venue
  opened_ticket_link int not null default 0, -- ... opened a show's source link
  primary key (day, campaign)
);

-- No policies: only the project's owner can read the totals, and only the function below adds to them.
alter table public.ad_visits enable row level security;
revoke all on public.ad_visits from anon, authenticated;

create or replace function public.record_ad_visit(p_step text, p_campaign text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_step is null or p_step not in ('arrived', 'stayed_30s', 'stayed_2m', 'show', 'ticket') then
    raise exception 'unknown step' using errcode = '22023';
  end if;

  insert into public.ad_visits as a (day, campaign, arrived, stayed_30s, stayed_2m, opened_show, opened_ticket_link)
  values (
    (now() at time zone 'America/New_York')::date,
    -- A fixed list, so nobody can fill the table with made-up names. Add new campaigns here.
    case when p_campaign in ('jams_test_1', 'livemusic_test_1', 'social_test_1') then p_campaign else 'other' end,
    (p_step = 'arrived')::int,
    (p_step = 'stayed_30s')::int,
    (p_step = 'stayed_2m')::int,
    (p_step = 'show')::int,
    (p_step = 'ticket')::int
  )
  on conflict (day, campaign) do update set
    arrived            = a.arrived + excluded.arrived,
    stayed_30s         = a.stayed_30s + excluded.stayed_30s,
    stayed_2m          = a.stayed_2m + excluded.stayed_2m,
    opened_show        = a.opened_show + excluded.opened_show,
    opened_ticket_link = a.opened_ticket_link + excluded.opened_ticket_link;
end;
$$;

revoke all on function public.record_ad_visit(text, text) from public;
grant execute on function public.record_ad_visit(text, text) to anon, authenticated;
