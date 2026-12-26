import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import { comingShows, fetchAll } from "./_lib/listings.js";
import { tonightNyc } from "./_lib/nights.js";
import { SITE_URL, buildSitemap, eventUrl, venueUrl } from "./_lib/seo.js";
import { liveTopics } from "./_lib/topics.js";

const supabase = createClient(
  process.env.VITE_SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY!,
);

export default async function handler(_req: VercelRequest, res: VercelResponse) {
  try {
    const tonight = tonightNyc();

    const [coming, venues, events] = await Promise.all([
      comingShows(supabase, tonight),
      fetchAll<{ id: string; name: string; last_scraped_at: string | null }>((from, to) =>
        supabase.from("venues").select("id, name, last_scraped_at").order("id").range(from, to),
      ),
      fetchAll<{ id: string; venue_id: string; event_name: string; created_at: string; hidden_reason: string | null }>((from, to) =>
        supabase
          .from("events")
          .select("id, venue_id, event_name, created_at, hidden_reason")
          .gte("date", tonight)
          .order("date")
          .order("id")
          .range(from, to),
      ),
    ]);

    const listed = events.filter((e) => !e.hidden_reason);
    // Pages of venues with nothing coming up stay open to search, but aren't offered to it.
    const withShows = new Set(listed.map((e) => e.venue_id));

    const xml = buildSitemap([
      { loc: `${SITE_URL}/` },
      ...liveTopics(coming, tonight).map(({ topic }) => ({ loc: `${SITE_URL}${topic.path}`, lastmod: tonight })),
      ...venues.filter((v) => withShows.has(v.id)).map((v) => ({ loc: venueUrl(v), lastmod: v.last_scraped_at?.slice(0, 10) })),
      ...listed.map((e) => ({ loc: eventUrl(e), lastmod: e.created_at.slice(0, 10) })),
    ]);

    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, s-maxage=21600, stale-while-revalidate=86400");
    return res.status(200).send(xml);
  } catch (err) {
    console.error("[sitemap] failed", err);
    return res.status(500).send("Sitemap unavailable");
  }
}
