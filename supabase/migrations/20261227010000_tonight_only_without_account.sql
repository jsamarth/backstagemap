-- Without an account, the site's public key reads shows only up to tonight. Signed-in visitors read
-- every date. The pages in api/ use the service role, which these rules don't affect.
--
-- Run this only after the site with sign-in is live: older code reads coming shows with the public key.
-- Safe to run twice. To undo it:
--   drop policy "Anyone can read events up to tonight" on public.events;
--   create policy "Events are publicly readable" on public.events for select using (true);

drop policy if exists "Events are publicly readable" on public.events;
drop policy if exists "Anyone can read events up to tonight" on public.events;
drop policy if exists "Signed-in visitors can read every event" on public.events;

-- "Tonight" lasts until 3 AM in New York, as in api/_lib/nights.ts.
create policy "Anyone can read events up to tonight" on public.events
  for select to anon
  using (date <= (select (now() at time zone 'America/New_York' - interval '3 hours')::date));

create policy "Signed-in visitors can read every event" on public.events
  for select to authenticated
  using (true);
