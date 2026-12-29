-- Extend existing anonymous campaign counts without creating a per-visitor identifier.
-- Apply before frontend code that sends activated and producthunt_launch.
alter table public.ad_visits
  add column if not exists activated int not null default 0;

-- Same fixed, incremental write-only RPC and existing table RLS/privileges.
create or replace function public.record_ad_visit(p_step text, p_campaign text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_step is null or p_step not in ('arrived', 'stayed_30s', 'stayed_2m', 'show', 'ticket', 'activated') then
    raise exception 'unknown step' using errcode = '22023';
  end if;

  insert into public.ad_visits as a (day, campaign, arrived, stayed_30s, stayed_2m, opened_show, opened_ticket_link, activated)
  values (
    (now() at time zone 'America/New_York')::date,
    -- A fixed list, so nobody can fill the table with made-up names. Add new campaigns here.
    case when p_campaign in ('jams_test_1', 'livemusic_test_1', 'social_test_1', 'producthunt_launch') then p_campaign else 'other' end,
    (p_step = 'arrived')::int,
    (p_step = 'stayed_30s')::int,
    (p_step = 'stayed_2m')::int,
    (p_step = 'show')::int,
    (p_step = 'ticket')::int,
    (p_step = 'activated')::int
  )
  on conflict (day, campaign) do update set
    arrived            = a.arrived + excluded.arrived,
    stayed_30s         = a.stayed_30s + excluded.stayed_30s,
    stayed_2m          = a.stayed_2m + excluded.stayed_2m,
    opened_show        = a.opened_show + excluded.opened_show,
    opened_ticket_link = a.opened_ticket_link + excluded.opened_ticket_link,
    activated          = a.activated + excluded.activated;
end;
$$;

revoke all on function public.record_ad_visit(text, text) from public;
grant execute on function public.record_ad_visit(text, text) to anon, authenticated;
