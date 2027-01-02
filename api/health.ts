import type { VercelRequest, VercelResponse } from "@vercel/node";
import { addDays, nycToday } from "./_lib/scrapeRules.js";
import { currentSnapshot, snapshotEnabled, snapshotHeaders, snapshotShows, SNAPSHOT_STALE_MS } from "./_lib/listingsSnapshot.js";
import { listingsClient } from "./_lib/supabase.js";

// Public, read-only health check for the listings pipeline. Returns 503 when the map
// is going stale, so an uptime check or the GitHub workflow can alert on it.

const supabase = listingsClient();

const MAX_HOURS_SINCE_SCRAPE = 48;
const MIN_UPCOMING_EVENTS = 100;
// A little over a day, because GitHub starts the daily check late at times.
const HOURS_OF_ERRORS = 25;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Cache-Control", "no-store");
  const now = new Date();
  const today = nycToday(now);
  // Independent read-path health; DB pipeline health remains separately visible below.
  if (req.query.cache === "1") {
    if (!snapshotEnabled()) return res.status(200).json({ enabled: false });
    try {
      const snapshot = await currentSnapshot();
      if (!snapshot) throw new Error("Snapshot unavailable");
      const ageSeconds = Math.max(0, Math.floor((now.getTime() - Date.parse(snapshot.publishedAt)) / 1000));
      const healthy = ageSeconds < SNAPSHOT_STALE_MS / 1000;
      snapshotHeaders(res, snapshot);
      return res.status(healthy ? 200 : 503).json({ enabled: true, healthy, ageSeconds, publishedAt: snapshot.publishedAt,
        upcomingShows: snapshotShows(snapshot, today).length });
    } catch {
      return res.status(503).json({ enabled: true, healthy: false, error: "Snapshot unavailable" });
    }
  }

  const [upcoming, nextWeek, latest, recentVenues, browserErrors] = await Promise.all([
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
    supabase
      .from("browser_errors")
      .select("times")
      .gte("hour", new Date(now.getTime() - HOURS_OF_ERRORS * 3_600_000).toISOString()),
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
    // Page loads on which the site broke (src/lib/browserErrors.ts), or null when we can't tell. Only the
    // number, because anyone can open this address. "healthy" stays about the listings.
    browserErrorsLastDay: browserErrors.data?.reduce((sum, { times }) => sum + times, 0) ?? null,
  };
  return res.status(body.healthy ? 200 : 503).json(body);
}
