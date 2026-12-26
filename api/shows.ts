import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import { fetchAll } from "./_lib/listings.js";
import { tonightNyc } from "./_lib/nights.js";
import { addDays } from "./_lib/scrapeRules.js";
import { SHOW_FIELDS, VENUE_FIELDS } from "./_lib/showFields.js";

// The app's listings. Vercel's cache keeps each answer for everyone, so a crowd costs the database
// about as much as one visitor. The scraper adds shows every half hour, so ten minutes old is fine.
// If the database fails, the last good answer is served for up to a day.
const SHARE = "public, s-maxage=600, stale-while-revalidate=3600, stale-if-error=86400";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (s: string) => DATE_RE.test(s) && !Number.isNaN(Date.parse(s));

// Public, read-only client. Row-level security applies, same as the browser app.
const supabase = createClient(
  process.env.VITE_SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY!,
);

/** GET /api/shows?from=2026-12-26&to=2026-12-27, or every show from a date on without `to`. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const from = String(req.query.from ?? "");
  const to = req.query.to === undefined ? null : String(req.query.to);
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  // A tab left open overnight can still ask for the night before.
  if (!isDate(from) || (to !== null && !isDate(to)) || from < addDays(tonightNyc(), -1)) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(400).send(JSON.stringify({ error: "from and to must be dates, from today on" }));
  }

  try {
    const shows = await fetchAll<object>((first, last) => {
      const query = supabase
        .from("events")
        .select(`${SHOW_FIELDS}, venues(${VENUE_FIELDS})`)
        .gte("date", from)
        .is("hidden_reason", null)
        .order("date")
        .order("time_start", { nullsFirst: false })
        .order("id");
      return (to ? query.lte("date", to) : query).range(first, last).returns<object[]>();
    });
    res.setHeader("Cache-Control", SHARE);
    return res.status(200).send(JSON.stringify(shows));
  } catch (err) {
    console.error("[shows] lookup failed", from, to, err);
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).send(JSON.stringify({ error: "Shows didn't load" }));
  }
}
