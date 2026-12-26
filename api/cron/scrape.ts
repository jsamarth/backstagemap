import type { VercelRequest, VercelResponse } from "@vercel/node";
import { waitUntil } from "@vercel/functions";
import { coverageReport, robotsReport } from "../_lib/coverage.js";
import { previewVenue, runScrapeBatch } from "../_lib/pipeline.js";
import { serviceClient } from "../_lib/supabase.js";
import { scheduleCaller } from "../_lib/scheduleAuth.js";

// Hobby plans cap functions at 300 seconds. The batch stops starting new venues
// at 200 seconds so the slowest one still finishes in time.
export const config = { maxDuration: 300 };

const DEFAULT_LIMIT = 6;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // ?venueId=... scrapes that one venue now, without waiting for its turn.
  const { venueId } = req.query;
  if (venueId !== undefined && (typeof venueId !== "string" || !UUID.test(venueId))) {
    return res.status(400).json({ error: "venueId must be a venue's id" });
  }

  // Preview deployments sit behind Vercel's login, so two manual checks are allowed there
  // without the cron secret: ?dryRun=1 scrapes one venue and saves no shows, and
  // ?runBatch=1 runs a real (small) batch, exactly as the cron would.
  if (process.env.VERCEL_ENV === "preview" && req.query.runBatch === "1") {
    const n = Math.min(Math.max(Number(req.query.limit) || 2, 1), 6);
    try {
      return res.status(200).json(await runScrapeBatch({ limit: n, concurrency: 3, budgetMs: 200_000, venueId }));
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
  // ?report=1 changes nothing: it counts venues with shows. ?report=lost lists the ones that have none now.
  // ?report=robots lists the venues whose robots.txt keeps the scraper from a page it reads.
  if (process.env.VERCEL_ENV === "preview" && req.query.report) {
    try {
      if (req.query.report === "robots") return res.status(200).json(await robotsReport(serviceClient()));
      const { list, ...summary } = await coverageReport(serviceClient());
      const lost = list.filter((v) => v.upcoming === 0 && (v.past > 0 || v.music));
      return res.status(200).json(req.query.report === "lost" ? lost : summary);
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }
  if (process.env.VERCEL_ENV === "preview" && req.query.dryRun === "1") {
    try {
      return res.status(200).json(await previewVenue(venueId));
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }

  const caller = await scheduleCaller(req.headers.authorization);
  if (!caller) return res.status(401).json({ error: "Unauthorized" });

  const requested = Number(req.query.limit);
  const limit = Number.isFinite(requested) && requested > 0 ? Math.min(requested, 12) : DEFAULT_LIMIT;

  const run = async () => {
    const summary = await runScrapeBatch({ limit, concurrency: 3, budgetMs: 200_000, venueId });
    console.log(
      `[cron/scrape] via=${caller} picked=${summary.picked} processed=${summary.processed} events=${summary.events} errors=${summary.errors} deferred=${summary.deferred} blocked=${summary.blocked} pruned=${JSON.stringify(summary.pruned)} seconds=${summary.seconds}`,
    );
    // Which venues came back empty or failed, so a lost venue shows up in the logs.
    console.log(`[cron/scrape] venues ${summary.results.map((r) => `${r.name}: ${r.status} ${r.events}`).join("; ")}`);
    return summary;
  };

  // GitHub's runner shouldn't sit waiting for minutes: answer now, keep working in the background.
  if (caller === "github") {
    waitUntil(run().catch((err) => console.error("[cron/scrape] failed", err)));
    return res.status(202).json({ started: true });
  }
  try {
    return res.status(200).json(await run());
  } catch (err) {
    console.error("[cron/scrape] failed", err);
    return res.status(500).json({ error: (err as Error).message });
  }
}
