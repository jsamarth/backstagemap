import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { localSupabase } from "./localSupabase";

// What someone can do with only the public key that ships in the site's JavaScript.
// A blocked update or delete returns no error, just zero rows, so each test checks the stored data.

const { url, anonKey, serviceRoleKey } = localSupabase();
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, serviceRoleKey, options);

const CELLAR = "00000000-0000-4000-8000-0000000000a1";
const QUARTET = "00000000-0000-4000-8000-0000000000e1";

async function signedInClient(): Promise<{ client: SupabaseClient; userId: string }> {
  const client = createClient(url, anonKey, options);
  const email = `test-${randomUUID()}@example.com`;
  const password = randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return { client, userId: data.user.id };
}

const visitors = {
  "a stranger": async () => createClient(url, anonKey, options),
  "a signed-in visitor": async () => (await signedInClient()).client,
};

const PROTECTED: Record<string, { key: string; change: Record<string, unknown>; add: Record<string, unknown> }> = {
  venues: {
    key: "id",
    change: { name: "Changed" },
    add: { name: "Added", address: "x", venue_type: "bar", latitude: 40.7, longitude: -73.9 },
  },
  events: {
    key: "id",
    change: { event_name: "Changed" },
    add: { venue_id: CELLAR, event_name: "Added", date: "2030-01-01", event_type: "dj" },
  },
  performers: { key: "id", change: { name: "Changed" }, add: { name: "Added", name_key: "added" } },
  event_performers: {
    key: "event_id",
    change: { position: 9 },
    add: { event_id: QUARTET, performer_id: "00000000-0000-4000-8000-0000000000f1" },
  },
  event_analytics: { key: "event_id", change: { downvotes: 999 }, add: { event_id: QUARTET, downvotes: 999 } },
};

for (const [who, connect] of Object.entries(visitors)) {
  for (const [table, { key, change, add }] of Object.entries(PROTECTED)) {
    test(`${who} can read but not change ${table}`, async () => {
      const client = await connect();
      const { data: row } = await admin.from(table).select("*").order(key).limit(1).single();
      expect(row, "the sample data has a row to attack").toBeTruthy();

      // Visitors may read only some event columns, so this asks for the key alone.
      const read = await client.from(table).select(key).eq(key, row[key]);
      expect(read.data?.length).toBeGreaterThan(0);

      const inserted = await client.from(table).insert(add);
      expect(inserted.error?.code, "insert is refused").toBe("42501");

      await client.from(table).update(change).eq(key, row[key]);
      await client.from(table).delete().eq(key, row[key]);
      const { data: after } = await admin.from(table).select("*").eq(key, row[key]).order(key).limit(1).single();
      expect(after).toEqual(row);
    });
  }

  test(`${who} can't read feedback or scrape logs`, async () => {
    const client = await connect();
    await admin.from("feedback").insert({ name: "Private", email: "private@example.com", thoughts: "x" });
    await admin.from("scrape_logs").insert({ workflow: "test", status: "success" });
    for (const table of ["feedback", "scrape_logs"]) {
      const { data } = await client.from(table).select("*");
      expect(data ?? [], table).toEqual([]);
    }
  });
}

test("bookmarks in the database are private to their owner", async () => {
  const [owner, other] = await Promise.all([signedInClient(), signedInClient()]);
  const saved = await owner.client.from("bookmarks").insert({ user_id: owner.userId, event_id: QUARTET });
  expect(saved.error).toBeNull();

  expect((await other.client.from("bookmarks").select("*").eq("user_id", owner.userId)).data).toEqual([]);
  await other.client.from("bookmarks").delete().eq("user_id", owner.userId);
  expect((await owner.client.from("bookmarks").select("*")).data).toHaveLength(1);

  const forged = await other.client.from("bookmarks").insert({ user_id: owner.userId, event_id: QUARTET });
  expect(forged.error?.code).toBe("42501");
});

for (const [who, connect] of Object.entries(visitors)) {
  test(`${who} can't read a venue's own event descriptions`, async () => {
    const client = await connect();
    const { data: row } = await admin.from("events").select("description").eq("id", QUARTET).single();
    expect(row?.description).toBeTruthy();
    const read = await client.from("events").select("description").eq("id", QUARTET);
    expect(read.data).toBeNull();
    expect(read.error?.code).toBe("42501");
  });
}

test("the public key alone reads no show after tonight, and an account reads them all", async () => {
  const tomorrow = "00000000-0000-4000-8000-0000000000e8";
  const [stranger, member] = await Promise.all([visitors["a stranger"](), visitors["a signed-in visitor"]()]);
  const ids = async (client: SupabaseClient) => (await client.from("events").select("id")).data!.map((e) => e.id);
  expect(await ids(stranger)).toContain(QUARTET);
  expect(await ids(stranger)).not.toContain(tomorrow);
  expect((await stranger.from("venues").select("events(id)").eq("id", "00000000-0000-4000-8000-0000000000a4")).data).toEqual([
    { events: expect.not.arrayContaining([{ id: tomorrow }]) },
  ]);
  expect(await ids(member)).toEqual(expect.arrayContaining([QUARTET, tomorrow]));
});

test("a stranger can add to the daily visit totals but not read or change them", async () => {
  const client = createClient(url, anonKey, options);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const totals = async () =>
    (await admin.from("daily_usage").select("*").eq("day", today).maybeSingle()).data ??
    { day: today, human_visits: 0, moved_map: 0, used_filter: 0, opened_show: 0, opened_ticket_link: 0, new_visitors: 0, came_back_in_week: 0 };
  const before = await totals();

  for (const [p_action, p_new_visit] of [["show", true], ["ticket", false], ["filter", false], ["map", true]]) {
    expect((await client.rpc("record_human_action", { p_action, p_new_visit })).error).toBeNull();
  }
  expect((await client.rpc("record_visitor", { p_days_since_first: 0 })).error).toBeNull();
  const after = {
    day: today,
    human_visits: before.human_visits + 2,
    moved_map: before.moved_map + 1,
    used_filter: before.used_filter + 1,
    opened_show: before.opened_show + 1,
    opened_ticket_link: before.opened_ticket_link + 1,
    new_visitors: before.new_visitors + 1,
    came_back_in_week: before.came_back_in_week,
  };
  expect(await totals()).toEqual(after);

  expect((await client.rpc("record_human_action", { p_action: "other", p_new_visit: true })).error?.code).toBe("22023");
  for (const p_days_since_first of [-1, 8, null]) {
    expect((await client.rpc("record_visitor", { p_days_since_first })).error?.code).toBe("22023");
  }
  expect((await client.from("daily_usage").select("*")).error?.code).toBe("42501");
  expect((await client.from("daily_usage").insert({ day: "2030-01-01" })).error?.code).toBe("42501");
  await client.from("daily_usage").update({ human_visits: 999 }).eq("day", today);
  await client.from("daily_usage").delete().eq("day", today);
  expect(await totals()).toEqual(after);
});

test("a return within a week is added to the day the visitor was new", async () => {
  const client = createClient(url, anonKey, options);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const day = new Date(Date.parse(today) - 3 * 86_400_000).toISOString().slice(0, 10);
  await admin.from("daily_usage").upsert({ day, new_visitors: 5, came_back_in_week: 1 });

  expect((await client.rpc("record_visitor", { p_days_since_first: 3 })).error).toBeNull();
  const { data } = await admin.from("daily_usage").select("new_visitors, came_back_in_week").eq("day", day).single();
  expect(data).toEqual({ new_visitors: 5, came_back_in_week: 2 });
});

test("a stranger can add to the ad totals but not read or change them", async () => {
  const client = createClient(url, anonKey, options);
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  for (const p_step of ["arrived", "stayed_30s", "stayed_2m", "show", "ticket", "activated"]) {
    expect((await client.rpc("record_ad_visit", { p_step, p_campaign: "made up by a stranger" })).error).toBeNull();
  }
  expect((await client.rpc("record_ad_visit", { p_step: "other", p_campaign: "jams_test_1" })).error?.code).toBe("22023");
  expect((await client.from("ad_visits").select("*")).error?.code).toBe("42501");
  await client.from("ad_visits").update({ arrived: 999 }).eq("day", day);
  const { data } = await admin.from("ad_visits").select("*").eq("day", day).eq("campaign", "other").single();
  expect(data.arrived).toBeLessThan(999);
  for (const column of ["arrived", "stayed_30s", "stayed_2m", "opened_show", "opened_ticket_link", "activated"]) {
    expect(data[column], column).toBeGreaterThan(0);
  }

  await client.rpc("record_ad_visit", { p_step: "arrived", p_campaign: "jams_test_1" });
  await client.rpc("record_ad_visit", { p_step: "arrived", p_campaign: "producthunt_launch" });
  await client.rpc("record_ad_visit", { p_step: "activated", p_campaign: "producthunt_launch" });
  const { data: rows } = await admin.from("ad_visits").select("campaign").eq("day", day).order("campaign");
  expect(rows, "unknown names share one row").toEqual([{ campaign: "jams_test_1" }, { campaign: "other" }, { campaign: "producthunt_launch" }]);
  const { data: launch } = await admin.from("ad_visits").select("arrived, activated").eq("day", day).eq("campaign", "producthunt_launch").single();
  expect(launch).toEqual({ arrived: 1, activated: 1 });
});

test("a stranger can report a browser error but not read, change or flood them", async () => {
  const client = createClient(url, anonKey, options);
  const report = (p_message: string, p_place = "app.js:1:2") => client.rpc("record_browser_error", { p_message, p_place, p_page: "/event" });
  const stored = async (message: string) => (await admin.from("browser_errors").select("place, page, times").eq("message", message)).data;
  const message = `TypeError: ${randomUUID()}`;

  expect((await report(message)).error).toBeNull();
  expect((await report(message)).error).toBeNull();
  // The hour can turn between the two.
  expect((await stored(message))!.reduce((sum, row) => sum + row.times, 0)).toBe(2);
  expect((await stored(message))![0]).toMatchObject({ place: "app.js:1:2", page: "/event" });

  for (const bad of ["", "x".repeat(201)]) expect((await report(bad)).error?.code).toBe("22023");
  expect((await report("x", "x".repeat(101))).error?.code).toBe("22023");
  expect((await client.from("browser_errors").select("*")).error?.code).toBe("42501");
  expect((await client.from("browser_errors").delete().eq("message", message)).error?.code).toBe("42501");

  await Promise.all(Array.from({ length: 70 }, (_, i) => report(`Flood ${i}`)));
  const { data: flood } = await admin.from("browser_errors").select("hour").like("message", "Flood %");
  // Reports that arrive together can each slip in just under the limit.
  expect(flood!.length).toBeLessThan(70);
  await admin.from("browser_errors").delete().or(`message.like.Flood *,message.eq.${message}`);
});

test("nobody can flood feedback, and an ordinary message still sends", async () => {
  const stranger = createClient(url, anonKey, options);
  const message = { name: "Load", email: "load@example.com", thoughts: "Hello" };
  // Refused as a whole, so no messages are left behind for the other tests.
  const flood = await stranger.from("feedback").insert(Array.from({ length: 201 }, () => message));
  expect(flood.status).toBe(429);
  const backdated = await stranger.from("feedback").insert(Array.from({ length: 201 }, () => ({ ...message, created_at: "2020-01-01" })));
  expect(backdated.status).toBe(429);
  expect((await stranger.from("feedback").insert({ ...message, thoughts: "x".repeat(1001) })).error?.code).toBe("23514");
  expect((await stranger.from("feedback").insert(message)).error).toBeNull();
});

test("a show counts at most 30 votes an hour", async () => {
  const stranger = createClient(url, anonKey, options);
  const { data: show } = await admin
    .from("events")
    .insert({ venue_id: CELLAR, event_name: "Vote target", date: "2020-01-01", event_type: "dj" })
    .select("id")
    .single();
  for (let i = 0; i < 20; i++) {
    for (const fn of ["increment_event_upvote", "increment_event_downvote"]) {
      expect((await stranger.rpc(fn, { p_event_id: show!.id })).error).toBeNull();
    }
  }
  const counted = await admin.from("event_analytics").select("upvotes, downvotes").eq("event_id", show!.id).single();
  expect(counted.data!.upvotes + counted.data!.downvotes).toBe(30);
  await admin.from("events").delete().eq("id", show!.id);
});
