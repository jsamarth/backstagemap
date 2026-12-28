import type { VercelRequest, VercelResponse } from "@vercel/node";
import { waitUntil } from "@vercel/functions";
import OpenAI from "openai";
import { genreBacklog } from "../_lib/genres.js";
import { noteGenres, previewPerformers, runPerformerBatch } from "../_lib/performers.js";
import { scheduleCaller } from "../_lib/scheduleAuth.js";
import { nycToday } from "../_lib/scrapeRules.js";
import { serviceClient } from "../_lib/supabase.js";

// Hobby plans cap functions at 300 seconds. MusicBrainz allows one request a second,
// so a run looks up at most 60 performers and stops starting events at 220 seconds.
export const config = { maxDuration: 300 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Preview deployments sit behind Vercel's login, so read-only checks are allowed there
  // without the cron secret: ?dryRun=1&names=A,B looks names up, ?dryRun=1&events=10
  // shows what would happen to the next upcoming events, and ?dryRun=1&genres=Union+Pool decides
  // the genres of one venue's shows, and ?dryRun=1&performerGenres=20 looks up what musicians play. None of them writes anything.
  if (process.env.VERCEL_ENV === "preview" && req.query.dryRun === "1") {
    try {
      if (req.query.performerGenres) {
        return res.status(200).json(await noteGenres(serviceClient(), Math.min(Number(req.query.performerGenres) || 10, 50), Date.now() + 40_000, true));
      }
      if (typeof req.query.genres === "string" && req.query.genres) {
        const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
        return res.status(200).json(
          await genreBacklog(serviceClient(), openai, nycToday(), { dryRun: true, venue: req.query.genres, budgetMs: 50_000 }),
        );
      }
      const names = typeof req.query.names === "string" ? req.query.names.split(",").map((n) => n.trim()).filter(Boolean) : undefined;
      const events = Number(req.query.events) || undefined;
      const match = typeof req.query.match === "string" ? req.query.match : undefined;
      return res.status(200).json(await previewPerformers({ names, events, match }));
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }

  const isPreviewRun = process.env.VERCEL_ENV === "preview" && req.query.runBatch === "1";
  const caller = isPreviewRun ? "preview" : await scheduleCaller(req.headers.authorization);
  if (!caller) return res.status(401).json({ error: "Unauthorized" });

  const run = async () => {
    const summary = await runPerformerBatch({ maxEvents: 40, maxLookups: 60, budgetMs: 220_000 });
    console.log(
      `[cron/performers] via=${caller} events=${summary.events} lookedUp=${summary.performersLookedUp} hidden=${summary.hidden.length} rechecked=${summary.rechecked} unlinked=${summary.unlinked} genres=${summary.genres} errors=${summary.errors} seconds=${summary.seconds}${summary.skipped ? ` skipped=${summary.skipped}` : ""}`,
    );
    return summary;
  };

  // GitHub's runner shouldn't sit waiting for minutes: answer now, keep working in the background.
  if (caller === "github") {
    waitUntil(run().catch((err) => console.error("[cron/performers] failed", err)));
    return res.status(202).json({ started: true });
  }
  try {
    return res.status(200).json(await run());
  } catch (err) {
    console.error("[cron/performers] failed", err);
    return res.status(500).json({ error: (err as Error).message });
  }
}
