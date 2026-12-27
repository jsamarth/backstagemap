// Sends a crowd at the local test copy, never at the live site (Vercel doesn't allow load tests there).
//
//   bun run test:db
//   bun tests/load.ts 10 60        # 10 new visitors a second for 60 seconds, 3 in 10 of them signing in
//   bun tests/load.ts 10 60 0.8    # the same with 8 in 10 signing in
//
// A small stand-in for Vercel's cache sits in front of api/shows.ts and api/listing.ts. Google isn't part
// of it: visitors sign in with a password, which costs the server more than Google's proof does. To get closer
// to the free Supabase server, first hold the database to its size:
//   docker update --cpus 1 --memory 512m --memory-swap 1g <the supabase_db container>

import { createClient } from "@supabase/supabase-js";
import { addDays } from "../api/_lib/scrapeRules";
import { SHOW_FIELDS, VENUE_FIELDS } from "../api/_lib/showFields";
import { tonightNyc } from "../api/_lib/nights";
import { localSupabase } from "./localSupabase";
import { newSession } from "./signIn";

const [rate = "10", seconds = "60", signingIn = "0.3"] = process.argv.slice(2);
const { url, anonKey, serviceRoleKey } = localSupabase();
process.env.VITE_SUPABASE_URL = url;
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = anonKey;
process.env.SUPABASE_SERVICE_ROLE_KEY = serviceRoleKey;
process.env.VITE_GOOGLE_CLIENT_ID = "load-test";
const { default: showsApi } = await import("../api/shows");
const { default: listingApi } = await import("../api/listing");

const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false } });
const tonight = tonightNyc();
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

// About what the live site had on December 26, 2026: 1,900 shows, 109 of them on the first night.
const VENUES = 220;
const SHOWS = 1900;
const TAG = "Load test";

async function clear() {
  await admin.from("venues").delete().like("name", `${TAG}%`).throwOnError();
}

async function fill(): Promise<string[]> {
  await clear();
  const { data: venues } = await admin
    .from("venues")
    .insert(
      Array.from({ length: VENUES }, (_, i) => ({
        name: `${TAG} venue ${i}`, address: `${i} Sample Street, Brooklyn, NY 11211`, neighborhood: "williamsburg", venue_type: "bar",
        website_url: `https://example.com/${crypto.randomUUID()}`, latitude: 40.7 + Math.random() / 10, longitude: -73.9 - Math.random() / 10,
      })),
    )
    .select("id")
    .throwOnError();
  const { data: shows } = await admin
    .from("events")
    .insert(
      Array.from({ length: SHOWS }, (_, i) => ({
        venue_id: venues![i % VENUES].id, event_name: `${crypto.randomUUID().slice(0, 18)} live`, artist_name: crypto.randomUUID().slice(0, 13),
        date: addDays(tonight, i < 109 ? 0 : Math.floor(45 * Math.random() ** 2) + 1), time_start: `${18 + (i % 6)}:00`,
        event_type: "live_band", price_type: "cover", price_amount: 10 + (i % 20), genres: ["jazz"], source_url: `https://example.com/${crypto.randomUUID()}`,
      })),
    )
    .select("id")
    .limit(1000)
    .throwOnError();
  return shows!.map((s) => s.id);
}

const times: Record<string, number[]> = {};
const failures: Record<string, number> = {};
let databaseBytes = 0;
let databaseReads = 0;
let authRequests = 0;
let siteBytes = 0;

async function timed(name: string, run: () => Promise<void>) {
  const start = performance.now();
  try {
    await run();
  } catch (err) {
    const key = `${name}: ${(err as Error).message}`;
    failures[key] = (failures[key] ?? 0) + 1;
  }
  (times[name] ??= []).push(performance.now() - start);
}

const headers = { apikey: anonKey, Authorization: `Bearer ${anonKey}`, "Accept-Encoding": "gzip", "Content-Type": "application/json" };

// Counts everything read from the database, by the visitors and by api/.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const res = await realFetch(input, init);
  const address = String(input instanceof Request ? input.url : input);
  if (address.startsWith(`${url}/auth/v1/`)) authRequests++;
  if (!address.startsWith(`${url}/rest/v1/`) || address.includes("/rpc/")) return res;
  databaseReads++;
  const body = await res.arrayBuffer();
  databaseBytes += Bun.gzipSync(new Uint8Array(body)).length;
  return new Response(body, res);
}) as typeof fetch;

async function read(path: string, token = anonKey) {
  const res = await fetch(`${url}/rest/v1/${path}`, { headers: { ...headers, Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as unknown[];
}
async function call(fn: string, body: object) {
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(String(res.status));
}

type Handler = typeof showsApi;
interface Kept {
  fresh: number;
  stale: number;
  body: string;
}

/** Asks one of the site's own addresses. Follows s-maxage and stale-while-revalidate, as one region of Vercel's cache would. */
const cache = new Map<string, Kept>();
async function ask(api: Handler, query: Record<string, string>, token?: string): Promise<string> {
  const key = new URLSearchParams(query).toString();
  const run = async () => {
    let status = 200;
    let control = "";
    let body = "";
    const res = {
      setHeader: (name: string, value: string) => { if (name === "Cache-Control") control = value; },
      status: (code: number) => ((status = code), res),
      send: (sent: string) => ((body = sent), res),
    };
    await api({ query, headers: token ? { authorization: `Bearer ${token}` } : {} } as never, res as never);
    if (status !== 200) throw new Error(String(status));
    if (!control.startsWith("public")) return body;
    const seconds = (name: string) => Number(control.match(new RegExp(`${name}=(\\d+)`))?.[1] ?? 0) * 1000;
    const fresh = Date.now() + seconds("s-maxage");
    cache.set(key, { fresh, stale: fresh + seconds("stale-while-revalidate"), body });
    return body;
  };
  const kept = cache.get(key);
  if (!kept || kept.stale < Date.now()) return run();
  if (kept.fresh < Date.now()) void run().catch(() => {});
  return kept.body;
}

/** A list of shows, checked: past tonight with an account, never without one. */
async function list(from: string, to: string | null, token?: string) {
  const needsAccount = !to || to > tonight;
  const until = needsAccount && !token ? tonight : to;
  const query = { from, ...(until && { to: until }), ...(needsAccount && token && { full: "1" }) };
  const body = await ask(showsApi, query, token);
  siteBytes += gzipped(body);
  const hasLater = body.includes(`"date":"${addDays(tonight, 1)}"`);
  if (hasLater !== (needsAccount && !!token)) throw new Error(hasLater ? "later nights without an account" : "later nights missing");
}

/** Compressing every answer again would slow the test down, and the same answers come back often. */
const sizes = new Map<number, number>();
function gzipped(body: string): number {
  if (!sizes.has(body.length)) sizes.set(body.length, Bun.gzipSync(body).length);
  return sizes.get(body.length)!;
}

const accounts: string[] = [];

const SAVED = `bookmarks?select=${encodeURIComponent(`events!inner(${SHOW_FIELDS},venues(${VENUE_FIELDS}))`.replace(/ /g, ""))}&order=created_at.desc`;

/** Saves a show to the account, as src/lib/accountShows.ts does, and reads the saved shows again. */
async function save(id: string, userId: string, token: string) {
  await read(`events?select=id&id=in.(${id})`, token);
  const res = await fetch(`${url}/rest/v1/bookmarks?on_conflict=user_id,event_id`, {
    method: "POST",
    headers: { ...headers, Authorization: `Bearer ${token}`, Prefer: "resolution=ignore-duplicates" },
    body: JSON.stringify([{ user_id: userId, event_id: id }]),
  });
  if (!res.ok) throw new Error(String(res.status));
  if ((await read(SAVED, token)).length !== 1) throw new Error("not only this visitor's own saved show");
}

/** Opens the map, maybe signs in, then maybe This week, Search and a show, about as fast as a curious person. */
async function visitor(shows: string[]) {
  let token: string | undefined;
  let userId = "";
  await timed("map", () => list(tonight, tonight));
  await wait(1000);
  await timed("count visit", () => call("record_human_action", { p_action: "map", p_new_visit: true }));
  if (Math.random() < Number(signingIn)) {
    await timed("sign in", async () => {
      const session = await newSession();
      accounts.push(session.user.id);
      token = session.access_token;
      userId = session.user.id;
    });
    if (token) await timed("saved shows", async () => void (await read(SAVED, token)));
  }
  if (Math.random() < 0.5) {
    await timed(token ? "week, account" : "week, none", () => list(tonight, addDays(tonight, 6), token));
    if (!token) await timed("night counts", async () => void (await ask(showsApi, { counts: "1" })));
  }
  await wait(1000);
  if (Math.random() < 0.3) await timed(token ? "search, account" : "search, none", () => list(tonight, null, token));
  await wait(1000);
  if (Math.random() < 0.6) {
    const id = pick(shows);
    await timed("open show", async () => {
      await Promise.all([
        ask(listingApi, { show: id }),
        read(`event_performers?select=position,performers(*)&event_id=eq.${id}`),
        call("increment_event_view", { p_event_id: id }),
        call("record_human_action", { p_action: "show", p_new_visit: false }),
      ]);
    });
    if (token && Math.random() < 0.5) await timed("save a show", () => save(id, userId, token!));
  }
}

const shows = await fill();
try {
  const end = Date.now() + Number(seconds) * 1000;
  // The scraper keeps saving shows meanwhile.
  const scraper = (async () => {
    while (Date.now() < end) {
      await admin.from("events").update({ parsed_at: new Date().toISOString() }).in("id", Array.from({ length: 40 }, () => pick(shows)));
      await wait(5000);
    }
  })();
  const visits: Promise<void>[] = [];
  while (Date.now() < end) {
    visits.push(visitor(shows));
    await wait(1000 / Number(rate));
  }
  await Promise.all([...visits, scraper]);

  console.log(`${visits.length} visitors, ${rate} a second, ${accounts.length} signed in`);
  for (const [name, all] of Object.entries(times)) {
    const sorted = all.sort((a, b) => a - b);
    const at = (p: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]);
    console.log(`  ${name.padEnd(15)} ${String(sorted.length).padStart(6)}  half ${at(0.5)} ms, 95% ${at(0.95)} ms, slowest ${at(1)} ms`);
  }
  const requests = Object.values(times).reduce((n, all) => n + all.length, 0);
  const failed = Object.values(failures).reduce((n, count) => n + count, 0);
  console.log(`  failed ${failed} of ${requests} (${((100 * failed) / requests).toFixed(2)}%)`, failures);
  console.log(`  database sent ${(databaseBytes / 1e6).toFixed(1)} MB in ${databaseReads} reads: ${(databaseBytes / 1e3 / visits.length).toFixed(1)} KB a visitor`);
  console.log(`  lists sent to browsers ${(siteBytes / 1e6).toFixed(1)} MB, sign-in requests ${authRequests}`);
} finally {
  await clear();
  for (const id of accounts) await admin.auth.admin.deleteUser(id);
}
