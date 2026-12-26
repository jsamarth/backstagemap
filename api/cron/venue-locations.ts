import type { VercelRequest, VercelResponse } from "@vercel/node";
import { serviceClient } from "../_lib/supabase.js";

export const config = { maxDuration: 60 };

// One-off, preview only: drops the tracking parameters Google listings add to venue links.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (process.env.VERCEL_ENV !== "preview") return res.status(404).json({ error: "Not found" });
  const supabase = serviceClient();
  const { data, error } = await supabase.from("venues").select("id, name, website_url").like("website_url", "%?%");
  if (error) return res.status(500).json({ error: error.message });
  const changes = data
    .filter((v) => /[?&](utm_|igshid=|hl=)/.test(v.website_url))
    .map((v) => ({ ...v, to: v.website_url.split("?")[0].replace(/([^:])\/\/+$/, "$1/") }));
  const failed: string[] = [];
  if (req.query.apply === "1") {
    for (const c of changes) {
      const { error: e } = await supabase.from("venues").update({ website_url: c.to }).eq("id", c.id);
      if (e) failed.push(`${c.name}: ${e.message}`);
    }
  }
  return res.status(200).json({ changes, failed });
}
