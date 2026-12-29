import type { VercelRequest, VercelResponse } from "@vercel/node";
import { tonightNyc } from "./_lib/nights.js";
import { SHOW_FIELDS, VENUE_FIELDS } from "./_lib/showFields.js";
import { listingsClient } from "./_lib/supabase.js";
import { comingVenues } from "./_lib/venueList.js";

const supabase = listingsClient();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function show(id: string) {
  const { data, error } = await supabase
    .from("shows")
    .select(`${SHOW_FIELDS}, venues(${VENUE_FIELDS})`)
    .eq("id", id)
    .is("hidden_reason", null)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** The coming dates of an event that repeats. */
async function dates(recurringId: string) {
  const { data, error } = await supabase
    .from("shows")
    .select("id, event_name, date")
    .eq("recurring_id", recurringId)
    .gte("date", tonightNyc())
    .is("hidden_reason", null)
    .order("date");
  if (error) throw error;
  return data;
}

async function venue(id: string) {
  const [venue, shows] = await Promise.all([
    supabase.from("venues").select(VENUE_FIELDS).eq("id", id).maybeSingle(),
    supabase
      .from("shows")
      .select(`${SHOW_FIELDS}, venues(${VENUE_FIELDS})`)
      .eq("venue_id", id)
      .gte("date", tonightNyc())
      .is("hidden_reason", null)
      .order("date")
      .order("time_start", { nullsFirst: false }),
  ]);
  if (venue.error) throw venue.error;
  if (shows.error) throw shows.error;
  return venue.data && { venue: venue.data, shows: shows.data };
}

/**
 * GET /api/listing?show=<id> or ?venue=<id>: one show, or a venue with its coming shows, or null.
 * ?dates=<recurring_id> gives the coming dates of an event that repeats.
 * ?venues=1 gives every venue with a show coming up, and the date of its next one.
 * Open to everyone on any date, because these are the pages people share and search engines read.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const [read, id] =
    req.query.show !== undefined
      ? [show, String(req.query.show)]
      : req.query.dates !== undefined
        ? [dates, String(req.query.dates)]
        : [venue, String(req.query.venue ?? "")];
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  try {
    const found =
      req.query.venues !== undefined ? await comingVenues(supabase, tonightNyc(), new Date()) : UUID_RE.test(id) ? await read(id) : null;
    res.setHeader("Cache-Control", found ? "public, s-maxage=600, stale-while-revalidate=3600, stale-if-error=86400" : "public, s-maxage=60");
    return res.status(200).send(JSON.stringify(found));
  } catch (err) {
    console.error("[listing] lookup failed", id, err);
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).send(JSON.stringify({ error: "The listing didn't load" }));
  }
}
