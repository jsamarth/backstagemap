// Server-only: a small, versioned private R2 snapshot separates public discovery reads
// from the database that runs the scraper, auth and writes.
import { AwsClient } from "aws4fetch";
import { gzipSync, gunzipSync } from "node:zlib";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { VercelResponse } from "@vercel/node";
import type { EventWithVenue, Venue } from "../../src/types/index.js";
import { SHOW_FIELDS, VENUE_FIELDS } from "./showFields.js";
import { addDays } from "./scrapeRules.js";
import { tonightNyc } from "./nights.js";
import { isListed } from "./listingFacts.js";

const MIN_UPCOMING = 100; // same launch health floor as /api/health
const HISTORY_DAYS = 30;
const MAX_ROWS = 45_000;
const MAX_BYTES = 32 * 1024 * 1024;
const MAX_GZIP_BYTES = 8 * 1024 * 1024;
export const SNAPSHOT_STALE_MS = 60 * 60_000;
export const SNAPSHOT_MAX_AGE_MS = 6 * 60 * 60_000;
const MEMORY_TTL_MS = 2 * 60_000;
const FAILURE_RETRY_MS = 15_000;
const KEY = "listings/v1.json.gz";
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const uuid = z.string().uuid();
const stringOrNull = z.string().nullable();
const venueSchema = z.object({
  id: uuid, name: z.string(), address: z.string(), neighborhood: stringOrNull,
  latitude: z.number(), longitude: z.number(), website_url: stringOrNull,
});
const eventSchema = z.object({
  id: uuid, venue_id: uuid, recurring_id: uuid.nullable(), event_name: z.string(),
  artist_name: stringOrNull, date: DAY, time_start: stringOrNull, time_end: stringOrNull,
  later_times: z.array(z.string()).nullable(), price_type: stringOrNull,
  price_amount: z.number().nullable(), price_confidence: stringOrNull,
  genres: z.array(z.string()).nullable(), event_type: z.string(), source_url: stringOrNull,
  hidden_reason: z.null(), minimum_spend_required: z.boolean().nullable(),
  minimum_spend_amount: z.number().nullable(), venues: venueSchema,
});
const schema = z.object({
  version: z.literal(1), publishedAt: z.string().datetime(), from: DAY,
  shows: z.array(eventSchema).max(MAX_ROWS), venues: z.array(venueSchema).max(MAX_ROWS),
});
export type ListingsSnapshot = {
  version: 1; publishedAt: string; from: string; shows: EventWithVenue[]; venues: Venue[];
};

export function validateSnapshot(value: unknown, now = new Date()): ListingsSnapshot {
  const s = schema.parse(value) as ListingsSnapshot;
  const published = Date.parse(s.publishedAt);
  if (published > now.getTime() + 60_000 || s.from !== addDays(tonightNyc(new Date(published)), -HISTORY_DAYS)) {
    throw new Error("Invalid snapshot date range");
  }
  const venues = new Set(s.venues.map(v => v.id));
  const ids = new Set(s.shows.map(e => e.id));
  if (ids.size !== s.shows.length || venues.size !== s.venues.length ||
      s.shows.some(e => e.date < s.from || e.venue_id !== e.venues.id || !venues.has(e.venue_id))) {
    throw new Error("Incomplete or inconsistent snapshot");
  }
  const coming = s.shows.filter(e => e.date >= tonightNyc(new Date(published)) && isListed(e));
  if (coming.length < MIN_UPCOMING) throw new Error("Too few upcoming shows; keep previous snapshot");
  return s;
}

function ageMs(s: ListingsSnapshot, now = Date.now()): number { return now - Date.parse(s.publishedAt); }
function usable(s: ListingsSnapshot, now = Date.now()): boolean {
  return ageMs(s, now) <= SNAPSHOT_MAX_AGE_MS && s.from <= addDays(tonightNyc(new Date(now)), -1);
}

export class SnapshotMissing extends Error {}
export class SnapshotInvalid extends Error {}

export interface SnapshotStore {
  read(): Promise<unknown>;
  write(snapshot: ListingsSnapshot): Promise<void>;
}

function config() {
  const { R2_LISTINGS_ACCOUNT_ID: account, R2_LISTINGS_BUCKET: bucket,
    R2_LISTINGS_ACCESS_KEY_ID: accessKeyId, R2_LISTINGS_SECRET_ACCESS_KEY: secretAccessKey } = process.env;
  if (!account || !/^[a-f0-9]{32}$/i.test(account) || !bucket || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) || !accessKeyId || !secretAccessKey) {
    throw new Error("Private listings bucket is not configured");
  }
  return { url: `https://${account}.r2.cloudflarestorage.com/${bucket}/${KEY}`, accessKeyId, secretAccessKey };
}

export function r2Store(): SnapshotStore {
  const { url, accessKeyId, secretAccessKey } = config();
  // No automatic retry on visitor traffic. The cache is checked before touching the DB.
  const aws = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto", retries: 0 });
  return {
    async read() {
      const res = await aws.fetch(url, { signal: AbortSignal.timeout(2500) });
      if (res.status === 404) throw new SnapshotMissing("No previous snapshot");
      if (!res.ok) throw new Error(`Snapshot GET returned ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length > MAX_GZIP_BYTES) throw new Error("Snapshot is too large");
      try {
        return JSON.parse(gunzipSync(bytes, { maxOutputLength: MAX_BYTES }).toString("utf8"));
      } catch {
        throw new SnapshotInvalid("Snapshot encoding invalid");
      }
    },
    async write(snapshot) {
      const raw = Buffer.from(JSON.stringify(snapshot));
      if (raw.length > MAX_BYTES) throw new Error("Snapshot is too large");
      const body = gzipSync(raw);
      if (body.length > MAX_GZIP_BYTES) throw new Error("Compressed snapshot is too large");
      // One atomic object overwrite: a failed refresh cannot leave a partial object.
      const res = await aws.fetch(url, { method: "PUT", body, headers: { "Content-Type": "application/gzip" }, signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`Snapshot PUT returned ${res.status}`);
    },
  };
}

/** Memory is a read-through optimization only. R2 is the durable last-known-good copy. */
export function createSnapshotReader(store: () => SnapshotStore, now: () => number = Date.now) {
  let last: ListingsSnapshot | null = null;
  let checkAfter = 0;
  let pending: Promise<ListingsSnapshot> | null = null;
  return async (): Promise<ListingsSnapshot> => {
    if (last && now() < checkAfter && usable(last, now())) return last;
    if (pending) return pending;
    pending = (async () => {
      await Promise.resolve(); // even a synchronous configuration failure clears pending
      try {
        const fresh = validateSnapshot(await store().read(), new Date(now()));
        if (!usable(fresh, now())) throw new Error("Listings snapshot expired");
        // Refuse a backwards update if another publishing task wrote an older object.
        if (last && fresh.publishedAt < last.publishedAt && usable(last, now())) return last;
        last = fresh;
        checkAfter = now() + MEMORY_TTL_MS;
        return fresh;
      } catch (err) {
        checkAfter = now() + FAILURE_RETRY_MS;
        if (last && usable(last, now())) {
          console.warn("[listings-cache] serving last-known-good in memory");
          return last;
        }
        throw err;
      } finally {
        pending = null;
      }
    })();
    return pending;
  };
}
const read = createSnapshotReader(r2Store);
export function snapshotEnabled(): boolean {
  return process.env.LISTINGS_CACHE_ENABLED === "1";
}
/** null only means explicitly disabled; an enabled cache never falls back to a bulk database read. */
export async function currentSnapshot(): Promise<ListingsSnapshot | null> {
  return snapshotEnabled() ? read() : null;
}

export function snapshotHeaders(res: VercelResponse, s: ListingsSnapshot | null): void {
  if (!s) return;
  const seconds = Math.max(0, Math.floor(ageMs(s) / 1000));
  res.setHeader("X-Listings-Source", "snapshot");
  res.setHeader("X-Listings-Age", String(seconds));
  res.setHeader("X-Listings-Stale", seconds >= SNAPSHOT_STALE_MS / 1000 ? "1" : "0");
}

/** Don't let CDN responses outlive the hard freshness budget. Never use for private/auth responses. */
export function snapshotPublicCache(s: ListingsSnapshot | null, fallback: string, maxAge = 300, allowStale = true): string {
  if (!s) return fallback;
  const remaining = Math.floor((SNAPSHOT_MAX_AGE_MS - ageMs(s)) / 1000);
  if (remaining <= 0) return "no-store";
  const ttl = Math.min(maxAge, remaining, ageMs(s) >= SNAPSHOT_STALE_MS ? 60 : 300);
  return `public, s-maxage=${ttl}${allowStale ? `, stale-while-revalidate=${Math.max(0, Math.min(ttl, remaining - ttl))}` : ""}`;
}

export function snapshotShows(s: ListingsSnapshot, from: string, to: string | null = null): EventWithVenue[] {
  return s.shows.filter(e => e.date >= from && (!to || e.date <= to));
}

/** A failed page, a truncated result, an empty calendar or a malformed row must not replace good data. */
async function all<T>(query: (first: number, last: number) => PromiseLike<{data: T[] | null; error: unknown; count?: number | null}>): Promise<T[]> {
  const rows: T[] = [];
  let expected: number | null | undefined;
  for (let from = 0; from < MAX_ROWS; from += 1000) {
    const { data, error, count } = await query(from, from + 999);
    if (from === 0) expected = count;
    if (error) throw error;
    if (!data) throw new Error("Missing page of snapshot rows");
    rows.push(...data);
    if (data.length < 1000) {
      if (expected != null && rows.length !== expected) throw new Error("Snapshot row count changed during refresh");
      return rows;
    }
  }
  throw new Error("Snapshot exceeds row limit; refusing to truncate");
}

export async function publishSnapshot(supabase: SupabaseClient, store: SnapshotStore = r2Store(), now = new Date()) {
  const from = addDays(tonightNyc(now), -HISTORY_DAYS);
  // Sequential bulk reads keep the Nano load low. No fallback to fields without mandatory minimums.
  const shows = await all<EventWithVenue>((first, last) => supabase.from("shows")
    .select(`${SHOW_FIELDS}, venues(${VENUE_FIELDS})`, first === 0 ? { count: "exact" } : {}).gte("date", from).is("hidden_reason", null)
    .order("date").order("time_start", { nullsFirst: false }).order("id").range(first, last).returns<EventWithVenue[]>());
  const venues = await all<Venue>((first, last) => supabase.from("venues").select(VENUE_FIELDS, first === 0 ? { count: "exact" } : {}).order("id").range(first, last).returns<Venue[]>());
  const snapshot = validateSnapshot({ version: 1, publishedAt: now.toISOString(), from, shows, venues }, now);
  // Compare the same upcoming range, not yesterday's historical archive. A suspicious
  // disappearance is more likely an interrupted upstream scrape than a useful refresh.
  try {
    const raw = await store.read();
    let previous: ListingsSnapshot | null;
    try { previous = validateSnapshot(raw, now); }
    catch { previous = null; console.warn("[listings-cache] replacing an invalid prior snapshot"); }
    if (previous) {
      if (previous.publishedAt > snapshot.publishedAt) throw new Error("Newer snapshot already published");
      const upcoming = (s: ListingsSnapshot) => s.shows.filter(e => e.date >= tonightNyc(now) && isListed(e)).length;
      if (ageMs(previous, now.getTime()) < SNAPSHOT_MAX_AGE_MS && upcoming(snapshot) < upcoming(previous) / 2)
        throw new Error("Upcoming listing count dropped by over 50%; keeping previous snapshot");
    }
  } catch (err) {
    if (!(err instanceof SnapshotMissing || err instanceof SnapshotInvalid)) throw err;
  }
  await store.write(snapshot);
  return { publishedAt: snapshot.publishedAt, shows: snapshot.shows.length, venues: snapshot.venues.length };
}
