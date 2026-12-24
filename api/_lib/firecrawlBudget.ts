// Caps Firecrawl calls per rolling 24 hours, whichever scheduler starts the scraper.
// Each call is recorded in scrape_logs before it is made, so every run sees the same count.
// Runs that overlap can go over by a few calls, because they count at the same moment.

import type { SupabaseClient } from "@supabase/supabase-js";

/** 30 a day is about 900 a month. Override with the FIRECRAWL_DAILY_CAP environment variable. */
export const DEFAULT_DAILY_CAP = 30;

/** A page needs Firecrawl but today's allowance is spent. Not the venue's fault: try again later. */
export class FirecrawlBudgetError extends Error {}

export function dailyCap(): number {
  const raw = process.env.FIRECRAWL_DAILY_CAP?.trim();
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 0 ? n : DEFAULT_DAILY_CAP;
}

async function reserve(supabase: SupabaseClient, cap: number): Promise<boolean> {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count, error } = await supabase
    .from("scrape_logs")
    .select("id", { count: "exact", head: true })
    .eq("workflow", "firecrawl")
    .gte("created_at", since);
  // If the count can't be read or saved, don't spend.
  if (error || count === null) return false;
  if (count >= cap) return false;
  const saved = await supabase.from("scrape_logs").insert({ workflow: "firecrawl", status: "success" });
  return !saved.error;
}

let last: Promise<unknown> = Promise.resolve();

/**
 * Takes one call from today's allowance. False means don't call Firecrawl.
 * Venues that aren't likely to have shows (likely = false) stop at a third of the allowance, so
 * a long list of bars can't use up what music venues need.
 */
export function reserveFirecrawlCall(supabase: SupabaseClient, likely = true): Promise<boolean> {
  // One at a time within a run, so venues scraped in parallel can't all take the last call.
  const next = last.then(() => reserve(supabase, likely ? dailyCap() : Math.floor(dailyCap() / 3)));
  last = next.catch(() => undefined);
  return next;
}
