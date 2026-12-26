-- How sure the site is of a show's price, and when the scraper last looked for one beyond the
-- calendar. This only adds: no show is changed, and the live site keeps working after it.

-- 'high': the price is stated for this show. 'medium': it is on the venue's site, but not tied to
-- this one show. Empty: not confirmed, which the site shows as low.
alter table public.events add column if not exists price_confidence text
  check (price_confidence in ('high', 'medium'));

-- Only the scraper uses this one, so visitors aren't granted it.
alter table public.events add column if not exists price_checked_at timestamptz;

-- Visitors may read only the columns they are granted (see 20261225000000_hide_event_descriptions).
grant select (price_confidence) on public.events to anon, authenticated;
