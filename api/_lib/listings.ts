import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "./scrapeRules.js";
import { SEO_EVENT_FIELDS, type SeoEvent } from "./seo.js";
import { VENUE_FIELDS, withShowFields } from "./showFields.js";
import { MAX_TOPIC_WEEKS } from "./topics.js";

const PAGE = 1000; // Supabase's default max rows per request
const MAX_ROWS = 45000; // Stay under the 50,000-URL sitemap limit
const KEEP_MS = 5 * 60_000;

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

let kept: { tonight: string; until: number; events: Promise<SeoEvent[]> } | null = null;

/**
 * Every show in the next four weeks. A crawler asks for many pages in a row, so each server
 * keeps the answer for a few minutes instead of asking the database again.
 */
export function comingShows(supabase: SupabaseClient, tonight: string): Promise<SeoEvent[]> {
  if (kept && kept.tonight === tonight && kept.until > Date.now()) return kept.events;
  const events = withShowFields((fields) => fetchAll<SeoEvent>((from, to) =>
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
  const entry = { tonight, until: Date.now() + KEEP_MS, events };
  kept = entry;
  // A failed load must not be remembered.
  events.catch(() => {
    if (kept === entry) kept = null;
  });
  return events;
}
