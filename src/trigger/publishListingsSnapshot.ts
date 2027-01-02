import { schedules } from "@trigger.dev/sdk";
import { publishSnapshot } from "../../api/_lib/listingsSnapshot";
import { serviceClient } from "../../api/_lib/supabase";

/** A production-only job; never repopulate a bucket from a preview DB. */
export const publishListings = schedules.task({
  id: "publish-listings-snapshot",
  cron: { pattern: "25,55 * * * *", timezone: "America/New_York", environments: ["PRODUCTION"] },
  queue: { name: "listings-snapshot", concurrencyLimit: 1 },
  maxDuration: 120,
  retry: { maxAttempts: 1 },
  run: async () => {
    if (process.env.LISTINGS_CACHE_PUBLISH !== "1") return { skipped: "Publisher disabled" };
    const result = await publishSnapshot(serviceClient(true));
    console.log("[listings-cache] published", result);
    return result;
  },
});
