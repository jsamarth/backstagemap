import type { VercelRequest, VercelResponse } from "@vercel/node";
import { signedInUser } from "./_lib/accounts.js";
import { isListed } from "./_lib/listingFacts.js";
import { fetchAll } from "./_lib/listings.js";
import { tonightNyc } from "./_lib/nights.js";
import { buildPreview, EMPTY_PREVIEW, parsePreviewOptions, previewLastNight } from "./_lib/previewShows.js";
import type { EventWithVenue } from "../src/types/index.js";
import { addDays } from "./_lib/scrapeRules.js";
import { VENUE_FIELDS, withShowFields } from "./_lib/showFields.js";
import { SIGN_IN_ON } from "./_lib/signInOn.js";
import { currentSnapshot, snapshotHeaders, snapshotPublicCache, snapshotShows, type ListingsSnapshot } from "./_lib/listingsSnapshot.js";
import { listingsClient } from "./_lib/supabase.js";

// The app's listings. Vercel's cache keeps each public answer for everyone, so a crowd costs the database
// about as much as one visitor. The scraper adds shows every half hour, so ten minutes old is fine.
// If the database fails, the last good answer is served for up to a day.
const SHARE = "public, s-maxage=600, stale-while-revalidate=3600, stale-if-error=86400";
const KEEP_MS = 10 * 60_000;
const RETRY_MS = 60_000;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (s: string) => DATE_RE.test(s) && !Number.isNaN(Date.parse(s));

const supabase = listingsClient();

type Show = EventWithVenue;

function load(from: string, to: string | null): Promise<Show[]> {
  return withShowFields((fields) => fetchAll<Show>((first, last) => {
    const query = supabase
      .from("shows")
      .select(`${fields}, venues(${VENUE_FIELDS})`)
      .gte("date", from)
      .is("hidden_reason", null)
      .order("date")
      .order("time_start", { nullsFirst: false })
      .order("id");
    return (to ? query.lte("date", to) : query).range(first, last).returns<Show[]>();
  }));
}

let kept: { tonight: string; until: number; shows: Promise<Show[]> } | null = null;

/**
 * Every show from last night on. Vercel can't share signed-in answers, so each server keeps the list itself.
 * If the database fails, the server goes on with the list it has and tries again a minute later.
 */
function everyShow(tonight: string): Promise<Show[]> {
  const before = kept?.tonight === tonight ? kept : null;
  if (before && before.until > Date.now()) return before.shows;
  const entry = { tonight, until: Date.now() + KEEP_MS, shows: load(addDays(tonight, -1), null) };
  if (before) {
    entry.shows = entry.shows.catch((err) => {
      console.error("[shows] kept the older list", err);
      entry.until = Date.now() + RETRY_MS;
      return before.shows;
    });
  }
  kept = entry;
  // A failed load must not be remembered.
  entry.shows.catch(() => {
    if (kept === entry) kept = null;
  });
  return entry.shows;
}

/**
 * GET /api/shows?from=2026-12-26&to=2026-12-27, or every show from a date on without `to`.
 * Without an account that stops at tonight. `full=1` with a visitor's token goes on to every date.
 * GET /api/shows?counts=1 says how many shows each coming night has, for anyone.
 * GET /api/shows?preview=1&options=<json> returns only a bounded, filtered preview.
 * POST /api/shows?preview=1 carries search text in its body (private, no-store).
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const answer = (status: number, cache: string, body: unknown) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", cache);
    return res.status(status).send(JSON.stringify(body));
  };
  const tonight = tonightNyc();
  let snapshot: ListingsSnapshot | null = null;
  const acquire = async () => {
    snapshot = await currentSnapshot();
    snapshotHeaders(res, snapshot);
    return snapshot;
  };
  const shared = () => snapshotPublicCache(snapshot, SHARE);

  try {
    if (req.query.counts !== undefined) {
      const cached = await acquire();
      const counts: Record<string, number> = {};
      for (const e of cached ? snapshotShows(cached, tonight) : await everyShow(tonight)) if (e.date >= tonight && isListed(e)) counts[e.date] = (counts[e.date] ?? 0) + 1;
      return answer(200, shared(), counts);
    }

    const from = String(req.query.from ?? "");
    const to = req.query.to === undefined ? null : String(req.query.to);
    // A tab left open overnight can still ask for the night before.
    if (!isDate(from) || (to !== null && !isDate(to)) || from < addDays(tonight, -1)) {
      return answer(400, "no-store", { error: "from and to must be dates, from today on" });
    }

    if (req.query.full !== undefined) {
      if (!(await signedInUser(req))) return answer(401, "private, no-store", { error: "Sign in to see later nights" });
      const cached = await acquire();
      const shows = cached ? snapshotShows(cached, from, to) : (await everyShow(tonight)).filter((e) => e.date >= from && (!to || e.date <= to));
      return answer(200, "private, no-store", shows);
    }

    if (req.query.preview !== undefined) {
      let raw: unknown;
      try {
        raw = req.method === "POST" ? req.body : JSON.parse(String(req.query.options ?? "{}"));
      } catch {
        return answer(400, "no-store", { error: "Invalid preview options" });
      }
      const options = parsePreviewOptions(raw);
      // Free-text search is only accepted in the body, never in a cache key or URL.
      if (req.method !== "POST" && options.search !== undefined)
        return answer(400, "no-store", { error: "Send search options in the request body" });
      const last = previewLastNight(tonight, options.variant);
      if (from > last || (to && from > to)) return answer(200, "no-store", EMPTY_PREVIEW);
      const cached = await acquire();
      const current = cached ? snapshotShows(cached, from, to) : await everyShow(tonight);
      return answer(200, req.method === "POST" ? "private, no-store" : shared(), buildPreview(current, tonight, from, to, options));
    }

    // Not kept: once that night comes, the same address has shows.
    if (SIGN_IN_ON && from > tonight) return answer(200, "no-store", []);
    const last = SIGN_IN_ON && (!to || to > tonight) ? tonight : to;
    const cached = await acquire();
    return answer(200, shared(), cached ? snapshotShows(cached, from, last) : await load(from, last));
  } catch (err) {
    console.error("[shows] lookup failed", err);
    return answer(503, "no-store", { error: "Shows didn't load" });
  }
}
