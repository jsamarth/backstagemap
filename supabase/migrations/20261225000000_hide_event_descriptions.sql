-- Event descriptions can be text copied from a venue's site, so visitors may no longer read
-- them. The performer job still uses them to find who plays, with the service role, which
-- these grants don't affect.
--
-- Run this only after the site that lists its columns is live: a page that still asks for
-- every column gets an error instead of shows.
--
-- Visitors keep every other column the table has when this runs, so it is safe before or after
-- 20261226000000_show_facts, and safe to run twice. A column added to events later is private
-- until it is granted.

do $$
declare
  readable text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into readable
    from information_schema.columns
   where table_schema = 'public' and table_name = 'events' and column_name <> 'description';

  -- Revoking the table also removes every column grant, so all of them are granted again.
  revoke select on public.events from anon, authenticated;
  execute format('grant select (%s) on public.events to anon, authenticated', readable);
end;
$$;
