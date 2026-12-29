import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { ALL_ITS_OWN, foldRecurring, setGenres } from "../api/_lib/recurring";
import { localSupabase } from "./localSupabase";

// One after another, because folding looks at every show.
test.describe.configure({ mode: "serial" });

// How the database stores what the dates of one event share, as the scraper uses it.

const { url, anonKey, serviceRoleKey } = localSupabase();
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, serviceRoleKey, options);
const CELLAR = "00000000-0000-4000-8000-0000000000a1";
const CLUB = "00000000-0000-4000-8000-0000000000a4";

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const scraped = (event_name: string, n: number, more: object = {}) => ({
  venue_id: CELLAR, event_name, date: day(n), event_type: "jam_session", artist_name: null, description: "Ours", genres: ["jazz"], price_type: "cover",
  price_amount: 10, price_confidence: "high", source_url: "https://example.com", parsed_at: new Date().toISOString(), ...ALL_ITS_OWN, ...more,
});
async function save(rows: object[]) {
  await admin.from("events").upsert(rows, { onConflict: "venue_id,date,event_name" }).throwOnError();
}
const read = async (name: string, from = "show_details") =>
  (await admin.from(from).select("*").ilike("event_name", name).order("date").throwOnError()).data!;

test("stores shared details once, and keeps what one date has of its own", async () => {
  const name = "Fold Test Jam";
  await save([scraped(name, 10), scraped(name.toUpperCase(), 17), scraped(name, 24, { price_amount: 40 }), scraped(name, 31, { genres: [] })]);
  const before = await read(name);
  await foldRecurring(admin);

  const stored = await read(name, "events");
  expect(new Set(stored.map((e) => e.recurring_id)).size).toBe(1);
  expect(stored[0].recurring_id).toBeTruthy();
  expect(stored.map((e) => e.own_details)).toEqual([[], [], ["price"], []]);
  expect(stored.map((e) => [e.description, e.event_type, e.genres, e.price_amount])).toEqual([
    [null, null, null, null], [null, null, null, null], [null, null, null, 40], [null, null, null, null],
  ]);

  // Everyone who reads the shows still gets every detail, under the same ids.
  const after = await read(name);
  expect(after.map((e) => e.id)).toEqual(before.map((e) => e.id));
  expect(after.map((e) => e.price_amount)).toEqual([10, 10, 40, 10]);
  expect(after.map((e) => e.genres)).toEqual(Array(4).fill(["jazz"]));
  expect(after.map((e) => e.description)).toEqual(Array(4).fill("Ours"));

  // A second run finds nothing to do.
  expect(await foldRecurring(admin)).toMatchObject({ dates_changed: 0, events_removed: 0 });

  // A genre reaches every date through the event.
  await setGenres(admin, [stored[1].id], ["blues"]);
  expect((await read(name)).map((e) => e.genres)).toEqual(Array(4).fill(["blues"]));

  // The next scrape finds a new price on every date but one that it can't confirm.
  const again = [10, 17, 24].map((n) => scraped(n === 17 ? name.toUpperCase() : name, n, { price_amount: 15 }));
  await save(again);
  expect((await read(name)).map((e) => e.price_amount), "right before folding too").toEqual([15, 15, 15, 10]);
  await foldRecurring(admin);
  expect((await read(name)).map((e) => e.price_amount)).toEqual([15, 15, 15, 10]);
  expect((await read(name)).map((e) => e.id)).toEqual(before.map((e) => e.id));

  await admin.from("events").delete().ilike("event_name", name).throwOnError();
  expect(await foldRecurring(admin)).toMatchObject({ events_removed: 1 });
});

test("leaves one date, other venues and old reads alone, and keeps another act's genre", async () => {
  await save([scraped("Fold Test Single", 10), scraped("Fold Test Live Music", 10, { artist_name: "A" }), scraped("Fold Test Live Music", 11, { artist_name: "A" }),
    scraped("Fold Test Live Music", 12, { artist_name: "B", genres: ["rock"] }), scraped("Fold Test Single", 11, { venue_id: CLUB }),
    ...[10, 11].map((n) => scraped("Fold Test Old", n, { parsed_at: "2026-12-01T00:00:00Z" }))]);
  await foldRecurring(admin);
  for (const name of ["Fold Test Single", "Fold Test Old"]) expect((await read(name)).map((e) => e.recurring_id)).toEqual([null, null]);
  expect((await read("Fold Test Live Music")).map((e) => [e.artist_name, e.genres[0]])).toEqual([["A", "jazz"], ["A", "jazz"], ["B", "rock"]]);
  await admin.from("events").delete().ilike("event_name", "Fold Test%").throwOnError();
  await foldRecurring(admin);
});

test("without an account, an event can be read only when one of its dates can", async () => {
  await save([scraped("Fold Test Later", 5), scraped("Fold Test Later", 6), scraped("Fold Test Tonight", -1), scraped("Fold Test Tonight", 6)]);
  await foldRecurring(admin);
  const stranger = createClient(url, anonKey, options);
  const { data: events } = await stranger.from("recurring_events").select("event_name").like("event_name", "Fold Test%");
  expect(events).toEqual([{ event_name: "Fold Test Tonight" }]);
  const { data: shows } = await stranger.from("shows").select("event_name, genres, venues(name)").like("event_name", "Fold Test%");
  expect(shows).toEqual([{ event_name: "Fold Test Tonight", genres: ["jazz"], venues: { name: "Test Cellar" } }]);

  expect((await stranger.from("recurring_events").select("description")).error?.code).toBe("42501");
  expect((await stranger.from("show_details").select("id")).error?.code).toBe("42501");
  expect((await stranger.from("recurring_events").update({ event_name: "Changed" }).like("event_name", "Fold%")).error?.code).toBe("42501");
  for (const [fn, args] of [["fold_recurring_events", { p_parsed_since: "2020-01-01" }], ["unfold_recurring_events", {}], ["set_genres", { p_ids: [], p_genres: [] }]] as const) {
    expect((await stranger.rpc(fn, args)).error?.code, fn).toBe("42501");
  }
  await admin.from("events").delete().ilike("event_name", "Fold Test%").throwOnError();
  await foldRecurring(admin);
});
