import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { EventWithVenue } from "../src/types/index.js";
import { signedInUser } from "./_lib/accounts.js";
import { isListed } from "./_lib/listingFacts.js";
import { capPreviewRows, type GateVariant } from "./_lib/previewShows.js";
import { hasEnded, tonightNyc } from "./_lib/nights.js";
import { VENUE_FIELDS, withShowFields } from "./_lib/showFields.js";
import { listingsClient } from "./_lib/supabase.js";
import { SIGN_IN_ON } from "./_lib/signInOn.js";
import { currentSnapshot, snapshotHeaders, snapshotPublicCache, snapshotShows, type ListingsSnapshot } from "./_lib/listingsSnapshot.js";
import { comingVenues, venuesOf } from "./_lib/venueList.js";

const supabase = listingsClient();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function show(id: string) {
  return withShowFields(async (fields) => {
    const { data, error } = await supabase.from("shows").select(`${fields}, venues(${VENUE_FIELDS})`).eq("id", id).is("hidden_reason", null).maybeSingle();
    if (error) throw error;
    return data;
  });
}

/** The coming dates of an event that repeats. */
async function dates(recurringId: string, full: boolean, variant: GateVariant) {
  const { data, error } = await supabase
    .from("shows")
    .select("id, event_name, date")
    .eq("recurring_id", recurringId)
    .gte("date", tonightNyc())
    .is("hidden_reason", null)
    .order("date");
  if (error) throw error;
  return SIGN_IN_ON && !full ? capPreviewRows(data, tonightNyc(), variant) : data;
}

async function venue(id: string, full: boolean, variant: GateVariant) {
  const [venue, shows] = await Promise.all([
    supabase.from("venues").select(VENUE_FIELDS).eq("id", id).maybeSingle(),
    withShowFields(async (fields) => {
      const result = await supabase
      .from("shows")
      .select(`${fields}, venues(${VENUE_FIELDS})`)
      .eq("venue_id", id)
      .gte("date", tonightNyc())
      .is("hidden_reason", null)
      .order("date")
      .order("time_start", { nullsFirst: false }).returns<EventWithVenue[]>();
      if (result.error) throw result.error;
      return result;
    }),
  ]);
  if (venue.error) throw venue.error;
  if (shows.error) throw shows.error;
  const rows = (shows.data ?? []).filter((e) => isListed(e) && !hasEnded(e));
  return venue.data && { venue: venue.data, shows: SIGN_IN_ON && !full ? capPreviewRows(rows, tonightNyc(), variant) : rows };

}

function cachedVenue(s: ListingsSnapshot, id: string, full: boolean, variant: GateVariant) {
  const v = s.venues.find(v => v.id === id);
  if (!v) return null;
  const rows = snapshotShows(s, tonightNyc()).filter(e => e.venue_id === id && isListed(e) && !hasEnded(e));
  return { venue: v, shows: SIGN_IN_ON && !full ? capPreviewRows(rows, tonightNyc(), variant) : rows };
}

function cachedDates(s: ListingsSnapshot, id: string, full: boolean, variant: GateVariant) {
  const rows = snapshotShows(s, tonightNyc()).filter(e => e.recurring_id === id).map(({id, event_name, date}) => ({id, event_name, date}));
  return SIGN_IN_ON && !full ? capPreviewRows(rows, tonightNyc(), variant) : rows;
}

/**
 * GET /api/listing?show=<id> or ?venue=<id>: one show, or a venue with its coming shows, or null.
 * ?dates=<recurring_id> gives the coming dates of an event that repeats.
 * ?venues=1 gives every venue with a show coming up, and the date of its next one.
 * Individual event links and venue metadata stay public for sharing/search engines. Bulk venue and
 * recurring date lists preview the next six nights; full=1 requires a verified account.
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
    const full = req.query.full !== undefined;
    if (full && !(await signedInUser(req))) {
      res.setHeader("Cache-Control", "private, no-store");
      return res.status(401).send(JSON.stringify({ error: "Sign in to see later nights" }));
    }
    const variant: GateVariant = req.query.variant === "control" ? "control" : "preview";
    const valid = req.query.venues !== undefined || UUID_RE.test(id);
    const snapshot = valid ? await currentSnapshot() : null;
    snapshotHeaders(res, snapshot);
    const found = !valid ? null : snapshot
      ? req.query.venues !== undefined ? venuesOf(snapshotShows(snapshot, tonightNyc()), new Date())
        : req.query.dates !== undefined ? cachedDates(snapshot, id, full, variant)
        : req.query.show !== undefined ? snapshot.shows.find(e => e.id === id) ?? await show(id)
        : cachedVenue(snapshot, id, full, variant)
      : req.query.venues !== undefined ? await comingVenues(supabase, tonightNyc(), new Date()) : await read(id, full, variant);
    res.setHeader("Cache-Control", full ? "private, no-store" : snapshotPublicCache(snapshot,
      found ? "public, s-maxage=600, stale-while-revalidate=3600, stale-if-error=86400" : "public, s-maxage=60", found ? 300 : 60));
    return res.status(200).send(JSON.stringify(found));
  } catch (err) {
    console.error("[listing] lookup failed", id, err);
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).send(JSON.stringify({ error: "The listing didn't load" }));
  }
}
