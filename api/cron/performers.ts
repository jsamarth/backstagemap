import type { VercelRequest, VercelResponse } from "@vercel/node";
import { waitUntil } from "@vercel/functions";
import { previewPerformers, runPerformerBatch } from "../_lib/performers.js";
import { scheduleCaller } from "../_lib/scheduleAuth.js";

// Hobby plans cap functions at 300 seconds. MusicBrainz allows one request a second,
// so a run looks up at most 60 performers and stops starting events at 220 seconds.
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

  const isPreviewRun = process.env.VERCEL_ENV === "preview" && req.query.runBatch === "1";
  const caller = isPreviewRun ? "preview" : await scheduleCaller(req.headers.authorization);
  if (!caller) return res.status(401).json({ error: "Unauthorized" });

  const run = async () => {
    const summary = await runPerformerBatch({ maxEvents: 40, maxLookups: 60, budgetMs: 220_000 });
    console.log(
      `[cron/performers] via=${caller} events=${summary.events} lookedUp=${summary.performersLookedUp} hidden=${summary.hidden.length} rechecked=${summary.rechecked} unlinked=${summary.unlinked} errors=${summary.errors} seconds=${summary.seconds}${summary.skipped ? ` skipped=${summary.skipped}` : ""}`,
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
