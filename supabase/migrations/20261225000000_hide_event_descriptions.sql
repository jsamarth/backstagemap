-- Event descriptions can be text copied from a venue's site, so visitors may no longer read
-- them. The performer job still uses them to find who plays, with the service role, which
-- these grants don't affect.
--
-- Run this only after the site that lists its columns is live: a page that still asks for
-- every column gets an error instead of shows.
--
-- A column added to events later is private until it is added to this list.

revoke select on public.events from anon, authenticated;
grant select (
  id, venue_id, event_name, artist_name, date, time_start, time_end, price_type, price_amount,
  event_type, source_url, recurring, parsed_at, created_at, hidden_reason, performers_checked_at
) on public.events to anon, authenticated;
