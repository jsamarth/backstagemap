import type { VercelRequest, VercelResponse } from "@vercel/node";
import { previewPerformers, runPerformerBatch } from "../_lib/performers.js";

// Hobby plans cap functions at 300 seconds. MusicBrainz allows one request a second,
// so a run looks up at most 30 new performers and stops starting events at 220 seconds.
export const config = { maxDuration: 300 };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Preview deployments sit behind Vercel's login, so read-only checks are allowed there
  // without the cron secret: ?dryRun=1&names=A,B looks names up, ?dryRun=1&events=10
  // shows what would happen to the next upcoming events. Neither writes anything.
  if (process.env.VERCEL_ENV === "preview" && req.query.dryRun === "1") {
    try {
      const names = typeof req.query.names === "string" ? req.query.names.split(",").map((n) => n.trim()).filter(Boolean) : undefined;
      const events = Number(req.query.events) || undefined;
      const match = typeof req.query.match === "string" ? req.query.match : undefined;
      return res.status(200).json(await previewPerformers({ names, events, match }));
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  }

  const secret = process.env.CRON_SECRET;
  const isPreviewRun = process.env.VERCEL_ENV === "preview" && req.query.runBatch === "1";
  if (!isPreviewRun && (!secret || req.headers.authorization !== `Bearer ${secret}`)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    const summary = await runPerformerBatch({ maxEvents: 40, maxLookups: 30, budgetMs: 220_000 });
    console.log(
      `[cron/performers] events=${summary.events} lookedUp=${summary.performersLookedUp} hidden=${summary.hidden.length} spotify=${summary.spotifyBackfilled} errors=${summary.errors} seconds=${summary.seconds}${summary.skipped ? ` skipped=${summary.skipped}` : ""}`,
    );
    return res.status(200).json(summary);
  } catch (err) {
    console.error("[cron/performers] failed", err);
    return res.status(500).json({ error: (err as Error).message });
  }
}
