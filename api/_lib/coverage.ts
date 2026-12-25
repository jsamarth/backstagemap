// Read-only report on which venues have shows, for finding venues the scraper has lost.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isMusicVenue } from "./musicVenues.js";
import { USER_AGENT } from "./pipeline.js";
import { robotsAllow } from "./robots.js";
import { addDays, nycToday, waitDays } from "./scrapeRules.js";

const PAGE = 1000; // Supabase's default max rows per request

export async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

type EventRow = { venue_id: string; date: string };
type VenueRow = {
  id: string;
  name: string;
  website_url: string | null;
  scrape_status: string;
  scrape_error: string | null;
  scrape_fail_count: number | null;
  scrape_provider: string | null;
  last_scraped_at: string | null;
  extracted_at: string | null;
  sub_urls: string[] | null;
};

const isDue = (v: VenueRow, now: Date) =>
  v.website_url !== null &&
  !/(facebook|instagram)\.com/i.test(v.website_url) &&
  (!v.last_scraped_at || Date.parse(v.last_scraped_at) < now.getTime() - waitDays(v.scrape_status) * 86_400_000);

/** Venues with at least one show per week, and what the scraper last made of each venue. */
export async function coverageReport(supabase: SupabaseClient, now: Date = new Date()) {
  const today = nycToday(now);
  const [venues, events, firecrawl] = await Promise.all([
    fetchAll<VenueRow>((from, to) =>
      supabase
        .from("venues")
        .select(
          "id, name, website_url, scrape_status, scrape_error, scrape_fail_count, scrape_provider, last_scraped_at, extracted_at, sub_urls",
        )
        .order("id")
        .range(from, to),
    ),
    fetchAll<EventRow>((from, to) => supabase.from("events").select("venue_id, date").order("id").range(from, to)),
    supabase
      .from("scrape_logs")
      .select("id", { count: "exact", head: true })
      .eq("workflow", "firecrawl")
      .gte("created_at", new Date(now.getTime() - 86_400_000).toISOString()),
  ]);

  const upcoming = new Map<string, number>();
  const past = new Map<string, { shows: number; last: string }>();
  const weeks = new Map<string, Set<string>>();
  for (const e of events) {
    if (e.date >= today) upcoming.set(e.venue_id, (upcoming.get(e.venue_id) ?? 0) + 1);
    else {
      const p = past.get(e.venue_id) ?? { shows: 0, last: e.date };
      past.set(e.venue_id, { shows: p.shows + 1, last: e.date > p.last ? e.date : p.last });
    }
    const week = addDays(e.date, -new Date(`${e.date}T00:00:00Z`).getUTCDay());
    if (!weeks.has(week)) weeks.set(week, new Set());
    weeks.get(week)!.add(e.venue_id);
  }

  const statuses: Record<string, number> = {};
  for (const v of venues) statuses[v.scrape_status] = (statuses[v.scrape_status] ?? 0) + 1;

  return {
    today,
    venues: venues.length,
    statuses,
    firecrawlCallsLast24h: firecrawl.count,
    due: venues.filter((v) => isDue(v, now)).length,
    dueMusicVenues: venues.filter((v) => isMusicVenue(v.name) && isDue(v, now)).length,
    venuesWithUpcomingShows: upcoming.size,
    venuesWithPastShows: past.size,
    venuesPerWeek: Object.fromEntries([...weeks].sort(([a], [b]) => (a < b ? -1 : 1)).map(([w, ids]) => [w, ids.size])),
    list: venues
      .map((v) => ({
        id: v.id,
        name: v.name,
        url: v.website_url,
        status: v.scrape_status,
        error: v.scrape_error?.slice(0, 120) ?? null,
        fails: v.scrape_fail_count ?? 0,
        provider: v.scrape_provider,
        scraped: v.last_scraped_at?.slice(0, 16) ?? null,
        extracted: v.extracted_at?.slice(0, 16) ?? null,
        calendars: v.sub_urls ?? [],
        music: isMusicVenue(v.name),
        upcoming: upcoming.get(v.id) ?? 0,
        past: past.get(v.id)?.shows ?? 0,
        lastPast: past.get(v.id)?.last ?? null,
      }))
      .sort((a, b) => b.past - a.past),
  };
}

/** Venues with a page the scraper reads (homepage or calendar) that their robots.txt puts off limits. */
export async function robotsReport(supabase: SupabaseClient, now: Date = new Date()) {
  const [venues, events] = await Promise.all([
    fetchAll<VenueRow>((from, to) =>
      supabase.from("venues").select("id, name, website_url, sub_urls").not("website_url", "is", null).order("id").range(from, to),
    ),
    fetchAll<EventRow>((from, to) =>
      supabase.from("events").select("venue_id, date").gte("date", nycToday(now)).order("id").range(from, to),
    ),
  ]);
  const upcoming = new Map<string, number>();
  for (const e of events) upcoming.set(e.venue_id, (upcoming.get(e.venue_id) ?? 0) + 1);

  const blocked: { id: string; name: string; upcoming: number; home: boolean; pages: string[] }[] = [];
  const queue = [...venues];
  await Promise.all(
    Array.from({ length: 40 }, async () => {
      for (let v = queue.shift(); v; v = queue.shift()) {
        const pages: string[] = [];
        for (const url of [v.website_url!, ...(v.sub_urls ?? []).slice(0, 3)]) {
          if (URL.canParse(url) && !(await robotsAllow(url, USER_AGENT))) pages.push(url);
        }
        if (pages.length > 0) {
          blocked.push({ id: v.id, name: v.name, upcoming: upcoming.get(v.id) ?? 0, home: pages.includes(v.website_url!), pages });
        }
      }
    }),
  );
  return { checked: venues.length, blocked: blocked.sort((a, b) => b.upcoming - a.upcoming) };
}
