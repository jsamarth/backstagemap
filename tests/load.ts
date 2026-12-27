// Sends a crowd at the local test copy, never at the live site (Vercel doesn't allow load tests there).
//
//   bun run test:db
//   bun tests/load.ts shared 10 60     # 10 new visitors a second for 60 seconds
//   bun tests/load.ts direct 10 60     # the same with every browser reading the database itself
//
// "shared" puts a small stand-in for Vercel's cache in front of api/shows.ts. To get closer to the free
// Supabase server, first hold the database to its size:
//   docker update --cpus 1 --memory 512m --memory-swap 1g <the supabase_db container>

import { createClient } from "@supabase/supabase-js";
import { SHOW_FIELDS, VENUE_FIELDS } from "../api/_lib/showFields";
import { addDays } from "../api/_lib/scrapeRules";
import { tonightNyc } from "../api/_lib/nights";
import { localSupabase } from "./localSupabase";

const [mode = "shared", rate = "10", seconds = "60"] = process.argv.slice(2);
const { url, anonKey, serviceRoleKey } = localSupabase();
process.env.VITE_SUPABASE_URL = url;
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = anonKey;
process.env.SUPABASE_SERVICE_ROLE_KEY = serviceRoleKey;
const { default: showsHandler } = await import("../api/shows");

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

// Counts everything read from the database, by the visitors and by api/shows.ts.
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const res = await realFetch(input, init);
  const address = String(input instanceof Request ? input.url : input);
  if (!address.startsWith(`${url}/rest/v1/`) || address.includes("/rpc/")) return res;
  databaseReads++;
  const body = await res.arrayBuffer();
  databaseBytes += Bun.gzipSync(new Uint8Array(body)).length;
  return new Response(body, res);
}) as typeof fetch;

async function read(path: string) {
  const res = await fetch(`${url}/rest/v1/${path}`, { headers });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as unknown[];
}
async function call(fn: string, body: object) {
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(String(res.status));
}

/** Follows s-maxage and stale-while-revalidate, as one region of Vercel's cache would. */
const cache = new Map<string, { fresh: number; stale: number }>();
async function shared(from: string, to: string | null) {
  const key = `${from}|${to}`;
  const run = async () => {
    let status = 200;
    let control = "";
    const res = {
      setHeader: (name: string, value: string) => { if (name === "Cache-Control") control = value; },
      status: (code: number) => ((status = code), res),
      send: () => res,
    };
    await showsHandler({ query: to ? { from, to } : { from } } as never, res as never);
    if (status !== 200) throw new Error(String(status));
    const seconds = (name: string) => Number(control.match(new RegExp(`${name}=(\\d+)`))?.[1] ?? 0) * 1000;
    const fresh = Date.now() + seconds("s-maxage");
    cache.set(key, { fresh, stale: fresh + seconds("stale-while-revalidate") });
  };
  const kept = cache.get(key);
  if (!kept || kept.stale < Date.now()) return run();
  if (kept.fresh < Date.now()) void run().catch(() => {});
}

async function direct(from: string, to: string | null) {
  const fields = encodeURIComponent(`${SHOW_FIELDS}, venues(${VENUE_FIELDS})`.replace(/ /g, ""));
  const range = `date=gte.${from}${to ? `&date=lte.${to}` : ""}`;
  for (let offset = 0; ; offset += 1000) {
    const rows = await read(`events?select=${fields}&${range}&order=date.asc,time_start.asc.nullslast,id.asc&offset=${offset}&limit=1000`);
    if (rows.length < 1000) return;
  }
}

const list = mode === "direct" ? direct : shared;

/** Opens the map, then maybe This week, Search and a show, about as fast as a curious person. */
async function visitor(shows: string[]) {
  await timed("map", () => list(tonight, tonight));
  await wait(1000);
  await timed("count visit", () => call("record_human_action", { p_action: "map", p_new_visit: true }));
  if (Math.random() < 0.5) await timed("this week", () => list(tonight, addDays(tonight, 6)));
  await wait(1000);
  if (Math.random() < 0.3) await timed("search", () => list(tonight, null));
  await wait(1000);
  if (Math.random() < 0.6) {
    const id = pick(shows);
    await timed("open show", async () => {
      await Promise.all([
        read(`events?select=${encodeURIComponent(`${SHOW_FIELDS}, venues(${VENUE_FIELDS})`.replace(/ /g, ""))}&id=eq.${id}`),
        read(`event_performers?select=position,performers(*)&event_id=eq.${id}`),
        call("increment_event_view", { p_event_id: id }),
        call("record_human_action", { p_action: "show", p_new_visit: false }),
      ]);
    });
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

  console.log(`${mode}: ${visits.length} visitors, ${rate} a second`);
  for (const [name, all] of Object.entries(times)) {
    const sorted = all.sort((a, b) => a - b);
    const at = (p: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]);
    console.log(`  ${name.padEnd(12)} ${String(sorted.length).padStart(6)}  half ${at(0.5)} ms, 95% ${at(0.95)} ms, slowest ${at(1)} ms`);
  }
  const requests = Object.values(times).reduce((n, all) => n + all.length, 0);
  const failed = Object.values(failures).reduce((n, count) => n + count, 0);
  console.log(`  failed ${failed} of ${requests} (${((100 * failed) / requests).toFixed(2)}%)`, failures);
  console.log(`  database sent ${(databaseBytes / 1e6).toFixed(1)} MB in ${databaseReads} reads: ${(databaseBytes / 1e3 / visits.length).toFixed(1)} KB a visitor`);
} finally {
  await clear();
}
