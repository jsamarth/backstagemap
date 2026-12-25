import type { VercelRequest, VercelResponse } from "@vercel/node";
import { serviceClient } from "../_lib/pipeline.js";
import { relocateVenues } from "../_lib/venueRelocation.js";

export const config = { maxDuration: 60 };

// Run by hand on a preview deployment, which sits behind Vercel's login. It writes to the live
// database only with ?apply=1; without it, it reports what would change.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (process.env.VERCEL_ENV !== "preview") return res.status(404).json({ error: "Not found" });
  try {
    return res.status(200).json(await relocateVenues(serviceClient(), { apply: req.query.apply === "1" }));
  } catch (err) {
    return res.status(500).json({ error: (err as Error).message });
  }
}
