import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import { SITE_URL, buildSitemap, eventUrl, venueUrl } from "./_lib/seo.js";

const supabase = createClient(
  process.env.VITE_SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY!,
);

const PAGE = 1000; // Supabase's default max rows per request
const MAX_ROWS = 45000; // Stay under the 50,000-URL sitemap limit

async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

export default async function handler(_req: VercelRequest, res: VercelResponse) {
  try {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

    const [venues, events] = await Promise.all([
      fetchAll<{ id: string; name: string; last_scraped_at: string | null }>((from, to) =>
        supabase.from("venues").select("id, name, last_scraped_at").order("id").range(from, to),
      ),
      fetchAll<{ id: string; event_name: string; created_at: string; hidden_reason?: string | null }>((from, to) =>
        supabase
          .from("events")
          .select("id, event_name, created_at, hidden_reason")
          .gte("date", today)
          .order("date")
          .order("id")
          .range(from, to),
      ),
    ]);

    const xml = buildSitemap([
      { loc: `${SITE_URL}/` },
      ...venues.map((v) => ({ loc: venueUrl(v), lastmod: v.last_scraped_at?.slice(0, 10) })),
      ...events.filter((e) => !e.hidden_reason).map((e) => ({ loc: eventUrl(e), lastmod: e.created_at.slice(0, 10) })),
    ]);

    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "public, s-maxage=21600, stale-while-revalidate=86400");
    return res.status(200).send(xml);
  } catch (err) {
    console.error("[sitemap] failed", err);
    return res.status(500).send("Sitemap unavailable");
  }
}
