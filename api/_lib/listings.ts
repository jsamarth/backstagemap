import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "./scrapeRules.js";
import { SEO_EVENT_FIELDS, type SeoEvent } from "./seo.js";
import { VENUE_FIELDS, withShowFields } from "./showFields.js";
import { MAX_TOPIC_WEEKS } from "./topics.js";

const PAGE = 1000; // Supabase's default max rows per request
const MAX_ROWS = 45000; // Stay under the 50,000-URL sitemap limit
const KEEP_MS = 15 * 60_000;
const RETRY_MS = 60_000;
const VENUES_AT_ONCE = 100; // Ids go in the address, which can't be endless

export async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

/** The rows of these venues only, so that a job with little to do doesn't load every show. */
export async function fetchOfVenues<T>(
  venueIds: string[],
  build: (ids: string[], from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < venueIds.length; i += VENUES_AT_ONCE) {
    const ids = venueIds.slice(i, i + VENUES_AT_ONCE);
    rows.push(...(await fetchAll<T>((from, to) => build(ids, from, to))));
  }
  return rows;
}

let kept: { tonight: string; until: number; events: Promise<SeoEvent[]> } | null = null;

/**
 * Every show in the next four weeks. A crawler asks for many pages in a row, so each server
 * keeps the answer for a while instead of asking the database again. When the database fails, it keeps
 * the older list and waits a minute, so that page views don't pile up on a database in trouble.
 */
export function comingShows(supabase: SupabaseClient, tonight: string): Promise<SeoEvent[]> {
  const before = kept?.tonight === tonight ? kept : null;
  if (before && before.until > Date.now()) return before.events;
  const loaded = withShowFields((fields) => fetchAll<SeoEvent>((from, to) =>
    supabase
      .from("shows")
      .select(`${fields}, venues(${VENUE_FIELDS})`)
      .gte("date", tonight)
      .lt("date", addDays(tonight, MAX_TOPIC_WEEKS * 7))
      .is("hidden_reason", null)
      .order("date")
      .order("id")
      .range(from, to)
      .returns<SeoEvent[]>(),
  ), SEO_EVENT_FIELDS);
  const entry = { tonight, until: Date.now() + KEEP_MS, events: loaded };
  if (before) {
    entry.events = loaded.catch((err) => {
      console.error("[listings] kept the older list", err);
      entry.until = Date.now() + RETRY_MS;
      return before.events;
    });
  }
  kept = entry;
  // A failed load must not be remembered.
  entry.events.catch(() => {
    if (kept === entry) kept = null;
  });
  return entry.events;
}
