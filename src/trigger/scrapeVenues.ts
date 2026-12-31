import { queue, schedules, schemaTask } from "@trigger.dev/sdk";
import { z } from "zod";
import { coverageReport, robotsReport } from "../../api/_lib/coverage";
import { findVenues as findNewVenues } from "../../api/_lib/findVenues";
import { genreBacklog } from "../../api/_lib/genres";
import { openaiClient, previewVenue, readOwnPage, runScrapeBatch } from "../../api/_lib/pipeline";
import { noteGenres } from "../../api/_lib/performers";
import { checkProof as checkListings } from "../../api/_lib/proof";
import { hideRepeats } from "../../api/_lib/repeats";
import { nycToday } from "../../api/_lib/scrapeRules";
import { serviceClient } from "../../api/_lib/supabase";
import { vetBacklog } from "../../api/_lib/vetting";

// The scraper runs here and not on Vercel, whose acceptable use policy doesn't allow scraping.

// One scrape at a time, so two runs never read the same venue or overspend Firecrawl.
const scraper = queue({ name: "scraper", concurrencyLimit: 1 });

// A batch stops starting new venues at 200 seconds, and a venue takes at most 150.
const BATCH = { concurrency: 6, budgetMs: 200_000 };
const MAX_SECONDS = 420;

async function scrape(options: { limit: number; venueId?: string }) {
  const summary = await runScrapeBatch({ ...BATCH, ...options });
  const { results, ...totals } = summary;
  console.log("[scrape-venues]", totals);
  // Which venues came back empty or failed, so a lost venue shows up in the logs.
  console.log(`[scrape-venues] venues ${results.map((r) => `${r.name}: ${r.status} ${r.events}`).join("; ")}`);
  return summary;
}

/** Scrapes the next venues that are due. */
export const scrapeVenues = schedules.task({
  id: "scrape-venues",
  // Production only: a development run would write to the live database too.
  cron: { pattern: "*/30 * * * *", timezone: "America/New_York", environments: ["PRODUCTION"] },
  queue: scraper,
  maxDuration: MAX_SECONDS,
  retry: { maxAttempts: 1 },
  // More than fit in the time. The ones not reached stay first in line.
  run: () => scrape({ limit: 60 }),
});

/**
 * Every scrape vets its own shows. This catches the ones it couldn't: shows saved before the vetting
 * step existed, and scrapes where the model gave no answer. Usually there is nothing to do.
 * Then it hides shows that are listed twice.
 */
export const vetListings = schedules.task({
  id: "vet-listings",
  cron: { pattern: "15,45 * * * *", timezone: "America/New_York", environments: ["PRODUCTION"] },
  queue: scraper,
  maxDuration: MAX_SECONDS,
  retry: { maxAttempts: 1 },
  run: async () => {
    const supabase = serviceClient();
    const vetted = await vetBacklog(supabase, openaiClient(), nycToday());
    const summary = { ...vetted, repeats: await hideRepeats(supabase, nycToday()) };
    console.log("[vet-listings]", summary);
    return summary;
  },
});

/**
 * Every scrape also decides its shows' genres. This does it for shows saved before that step existed,
 * for scrapes where it failed, and again once more is known about who plays.
 */
export const findGenres = schedules.task({
  id: "find-genres",
  cron: { pattern: "5,35 * * * *", timezone: "America/New_York", environments: ["PRODUCTION"] },
  queue: scraper,
  maxDuration: MAX_SECONDS,
  retry: { maxAttempts: 1 },
  run: async () => {
    const supabase = serviceClient();
    // What musicians play goes first, because it helps to judge their shows. MusicBrainz allows one question a second.
    const acts = await noteGenres(supabase, 300, Date.now() + 130_000).catch((err: Error) => {
      console.warn(`[find-genres] acts failed: ${err.message}`);
      return [];
    });
    const summary = { acts: acts.length, ...(await genreBacklog(supabase, openaiClient(), nycToday(), { budgetMs: 200_000 })) };
    console.log("[find-genres]", summary);
    return summary;
  },
});

/**
 * Looks for places with music that we don't list yet, and adds them. It has a queue of its own because it
 * never uses Firecrawl or reads a venue that scrape-venues reads. Once through the list, it rests for a month.
 */
export const findVenues = schedules.task({
  id: "find-venues",
  cron: { pattern: "10,40 * * * *", timezone: "America/New_York", environments: ["PRODUCTION"] },
  queue: { concurrencyLimit: 1 },
  maxDuration: MAX_SECONDS,
  retry: { maxAttempts: 1 },
  run: async () => {
    const summary = await findNewVenues({ budgetMs: 240_000, concurrency: 12 });
    console.log("[find-venues]", summary);
    return summary;
  },
});

/**
 * The trial of "no proof, no listing": checks every listing against the page it came from, and saves what
 * the rule would hide or leave blank under `proof_check` in scrape_logs. It changes no listing.
 */
export const checkProof = schedules.task({
  id: "check-proof",
  cron: { pattern: "20,50 * * * *", timezone: "America/New_York", environments: ["PRODUCTION"] },
  queue: { concurrencyLimit: 1 },
  maxDuration: MAX_SECONDS,
  retry: { maxAttempts: 1 },
  run: async () => {
    const summary = await checkListings(serviceClient(), openaiClient(), nycToday(), readOwnPage);
    console.log("[check-proof]", summary);
    return summary;
  },
});

/** Run by hand from the dashboard's Test page: scrapes one venue now, or only shows what it would find. */
export const scrapeVenue = schemaTask({
  id: "scrape-venue",
  schema: z.object({ venueId: z.string().uuid(), dryRun: z.boolean().default(false) }),
  queue: scraper,
  maxDuration: MAX_SECONDS,
  retry: { maxAttempts: 1 },
  run: async ({ venueId, dryRun }) => (dryRun ? previewVenue(venueId) : scrape({ limit: 1, venueId })),
});

/**
 * Run by hand, changes nothing. "summary" counts venues with shows, "lost" lists those that have
 * none now, and "robots" lists those whose robots.txt keeps the scraper from a page it reads.
 */
export const scraperReport = schemaTask({
  id: "scraper-report",
  schema: z.object({ kind: z.enum(["summary", "lost", "robots"]).default("summary") }),
  maxDuration: MAX_SECONDS,
  retry: { maxAttempts: 1 },
  run: async ({ kind }) => {
    if (kind === "robots") return robotsReport(serviceClient());
    const { list, ...summary } = await coverageReport(serviceClient());
    return kind === "lost" ? list.filter((v) => v.upcoming === 0 && (v.past > 0 || v.music)) : summary;
  },
});
