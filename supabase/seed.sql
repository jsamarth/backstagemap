-- Sample data for the local test copy only. `supabase start` and `supabase db reset` load
-- it into the database in Docker; nothing here is sent to the hosted project.
-- Every venue and show is made up. Dates are relative to tonight in New York, which lasts until 3 AM.

insert into public.venues (id, name, address, neighborhood, venue_type, website_url, latitude, longitude, scrape_status, extracted_at) values
  ('00000000-0000-4000-8000-0000000000a1', 'Test Cellar', '1 Sample St, Brooklyn, NY', 'williamsburg', 'bar', 'https://example.com/cellar', 40.7140, -73.9610, 'extracted', now()),
  ('00000000-0000-4000-8000-0000000000a2', 'Test Loft', '2 Sample St, Brooklyn, NY', 'bushwick', 'performance_venue', 'https://example.com/loft', 40.7010, -73.9250, 'extracted', now()),
  ('00000000-0000-4000-8000-0000000000a3', 'Test Cafe', '3 Sample St, New York, NY', null, 'cafe', null, 40.7260, -73.9830, 'extracted', now()),
  ('00000000-0000-4000-8000-0000000000a4', 'Test Club', '4 Sample St, New York, NY', 'east_village', 'club', 'https://example.com/club', 40.7300, -73.9890, 'extracted', now());

with d as (select (now() at time zone 'America/New_York' - interval '3 hours')::date as today)
insert into public.events (id, venue_id, event_name, artist_name, date, time_start, time_end, price_type, price_amount, description, event_type, source_url, hidden_reason)
select e.id::uuid, e.venue_id::uuid, e.event_name, e.artist_name, d.today + e.day_offset, e.time_start::time, e.time_end::time,
       e.price_type::public.price_type, e.price_amount, e.description, e.event_type::public.event_type, e.source_url, e.hidden_reason
from d, (values
  -- Tonight: two shows at one venue, one each at two others.
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000a1', 'Sample Quartet', 'Sample Quartet', 0, '20:00', '22:00', 'free', null::numeric, 'A made-up jazz set.', 'live_band', 'https://example.com/quartet', null::text),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000a1', 'Sample Late Set', 'DJ Sample', 0, '23:30', null, 'cover', 10, null, 'dj', null, null),
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000a2', 'Sample Headliner', 'The Samples', 0, '19:00', null, 'ticketed', 25, null, 'live_band', 'https://example.com/headliner', null),
  ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-0000000000a3', 'Sample Open Mic', null, 0, '15:00', null, 'free', null, null, 'open_mic', null, null),
  -- Voted inaccurate, but votes come from anyone and never hide a show.
  ('00000000-0000-4000-8000-0000000000e6', '00000000-0000-4000-8000-0000000000a4', 'Wrong Listing', null, 0, '20:00', null, 'free', null, null, 'dj', null, null),
  -- Should never be shown: hidden by the performer job, already past.
  ('00000000-0000-4000-8000-0000000000e5', '00000000-0000-4000-8000-0000000000a2', 'Hidden Comedy Hour', 'A Comedian', 0, '21:00', null, 'ticketed', 20, null, 'live_band', null, 'not_music'),
  ('00000000-0000-4000-8000-0000000000e7', '00000000-0000-4000-8000-0000000000a4', 'Past Show', null, -1, '20:00', null, 'free', null, null, 'dj', null, null),
  ('00000000-0000-4000-8000-0000000000e8', '00000000-0000-4000-8000-0000000000a4', 'Tomorrow Session', null, 1, '21:00', null, 'free', null, null, 'jam_session', null, null)
) as e(id, venue_id, event_name, artist_name, day_offset, time_start, time_end, price_type, price_amount, description, event_type, source_url, hidden_reason);

-- A nightly show for the next two weeks, so "This weekend" has listings on any day.
insert into public.events (venue_id, event_name, date, time_start, price_type, event_type, parsed_at)
select '00000000-0000-4000-8000-0000000000a4', 'Nightly Residency', (now() at time zone 'America/New_York' - interval '3 hours')::date + n, '22:00', 'cover', 'dj', now()
from generate_series(2, 14) as n;

insert into public.event_analytics (event_id, downvotes) values
  ('00000000-0000-4000-8000-0000000000e6', 3);

insert into public.performers (id, name, name_key, kind, spotify_url, checked_at) values
  ('00000000-0000-4000-8000-0000000000f1', 'The Samples', 'the samples', 'musician', 'https://open.spotify.com/artist/sample', now()),
  -- Saved by the performer job for nights without a named act.
  ('00000000-0000-4000-8000-0000000000f2', '[Karaoke]', 'karaoke', 'unknown', null, now());
insert into public.event_performers (event_id, performer_id) values
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000f1'),
  ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-0000000000f2');

-- Tonight's shows have a genre, a second set or no stated price, as the scraper would save them.
update public.events set genres = '{jazz}', later_times = '{22:30}' where id = '00000000-0000-4000-8000-0000000000e1';
update public.events set genres = '{electronic}' where id = '00000000-0000-4000-8000-0000000000e2';
update public.events set genres = '{rock}' where id = '00000000-0000-4000-8000-0000000000e3';
update public.events set price_type = null where id = '00000000-0000-4000-8000-0000000000e6';
update public.events set price_confidence = 'high' where id in ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000e3');
update public.events set price_confidence = 'medium' where id = '00000000-0000-4000-8000-0000000000e2';

-- What the scraper does after each batch: the residency's shared details move to recurring_events.
select public.fold_recurring_events('2020-01-01');
