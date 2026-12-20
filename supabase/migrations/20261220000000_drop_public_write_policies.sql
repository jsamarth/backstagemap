-- Security fix: the policies below let anyone holding the public (anon) key insert,
-- update or delete every venue, event and scrape log. That key ships in the website's
-- JavaScript, so anyone could wipe the listings. All writers (the Vercel cron, the
-- Trigger.dev tasks and the scripts in /scripts) now use the service role key, which
-- bypasses row-level security, so these policies are no longer needed.
--
-- Public reads are unaffected ("Venues are publicly readable", "Events are publicly
-- readable"). Event analytics still write through their SECURITY DEFINER functions, and
-- feedback keeps its own insert policy.

DROP POLICY IF EXISTS "Anyone can write venues" ON public.venues;
DROP POLICY IF EXISTS "Anyone can write events" ON public.events;
DROP POLICY IF EXISTS "Anyone can write scrape_logs" ON public.scrape_logs;
