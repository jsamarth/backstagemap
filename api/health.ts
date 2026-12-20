import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import { addDays, nycToday } from "./_lib/scrapeRules.js";

// Public, read-only health check for the listings pipeline. Returns 503 when the map
// is going stale, so an uptime check or the GitHub workflow can alert on it.

const supabase = createClient(
  process.env.VITE_SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY!,
);

const MAX_HOURS_SINCE_SCRAPE = 48;
const MIN_UPCOMING_EVENTS = 100;

export default async function handler(_req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  const now = new Date();
  const today = nycToday(now);

  const [upcoming, nextWeek, latest, recentVenues] = await Promise.all([
    supabase.from("events").select("id", { count: "exact", head: true }).gte("date", today),
    supabase
      .from("events")
      .select("id", { count: "exact", head: true })
      .gte("date", today)
      .lte("date", addDays(today, 6)),
    supabase
      .from("venues")
      .select("extracted_at")
      .not("extracted_at", "is", null)
      .order("extracted_at", { ascending: false })
      .limit(1),
    supabase
      .from("venues")
      .select("id", { count: "exact", head: true })
      .gte("extracted_at", new Date(now.getTime() - MAX_HOURS_SINCE_SCRAPE * 3_600_000).toISOString()),
  ]);

  const failed = [upcoming, nextWeek, latest, recentVenues].find((r) => r.error);
  if (failed?.error) {
    return res.status(500).json({ healthy: false, error: failed.error.message });
  }

  const lastScrapeAt = (latest.data?.[0] as { extracted_at: string } | undefined)?.extracted_at ?? null;
  const hoursSinceScrape = lastScrapeAt ? (now.getTime() - Date.parse(lastScrapeAt)) / 3_600_000 : null;

  const problems: string[] = [];
  if (hoursSinceScrape === null || hoursSinceScrape > MAX_HOURS_SINCE_SCRAPE) {
    problems.push(`No venue scraped in the last ${MAX_HOURS_SINCE_SCRAPE} hours`);
  }
  if ((upcoming.count ?? 0) < MIN_UPCOMING_EVENTS) {
    problems.push(`Only ${upcoming.count ?? 0} upcoming events (want at least ${MIN_UPCOMING_EVENTS})`);
  }

  const body = {
    healthy: problems.length === 0,
    problems,
    today,
    upcomingEvents: upcoming.count ?? 0,
    eventsNext7Days: nextWeek.count ?? 0,
    venuesScrapedLast48h: recentVenues.count ?? 0,
    lastScrapeAt,
    hoursSinceScrape: hoursSinceScrape === null ? null : Math.round(hoursSinceScrape * 10) / 10,
  };
  return res.status(body.healthy ? 200 : 503).json(body);
}
