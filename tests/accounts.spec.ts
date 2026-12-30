import { createHash } from "node:crypto";
import { expect, test as base, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { PAGES_URL } from "../playwright.config";
import { localSupabase } from "./localSupabase";
import { newSession, signIn } from "./signIn";

// What an account opens, on the built site with the functions in api/ behind it. Google is played by
// the test: nothing here contacts it.

const { url, anonKey, serviceRoleKey } = localSupabase();
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, serviceRoleKey, options);

const TOMORROW_SESSION = "00000000-0000-4000-8000-0000000000e8";
const QUARTET = "00000000-0000-4000-8000-0000000000e1";
const CLUB = "00000000-0000-4000-8000-0000000000a4";
const day = (n: number) =>
  new Date(Date.now() - 3 * 3_600_000 + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

const test = base.extend({
  page: async ({ page }, use) => {
    await page.route((url) => !["localhost", "127.0.0.1"].includes(url.hostname), (route) => route.abort());
    await page.clock.setFixedTime(new Date(`${day(0)}T17:00:00Z`));
    await use(page);
  },
});
test.use({ baseURL: PAGES_URL });

const main = (page: Page) => page.getByRole("main");
const night = (page: Page, index: number) => page.getByRole("navigation", { name: "Choose a night" }).getByRole("button").nth(index);
const google = (page: Page) => page.getByRole("button", { name: "Continue with Google" });

test("the server gives later nights only to someone signed in, and never shares those answers", async ({ request }) => {
  const { access_token } = await newSession();
  const get = async (query: string, token?: string) => {
    const res = await request.get(`/api/shows?${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const body = await res.json();
    return { status: res.status(), cache: res.headers()["cache-control"], names: Array.isArray(body) ? body.map((s) => s.event_name) : [] };
  };
  const week = `from=${day(0)}&to=${day(6)}`;

  for (const query of [week, `from=${day(0)}`]) {
    const open = await get(query);
    expect(open.names).toContain("Sample Quartet");
    expect(open.names).not.toContain("Tomorrow Session");
    // A token alone changes nothing, so this address always has the same answer.
    expect((await get(query, access_token)).names).toEqual(open.names);
  }
  const tomorrow = await get(`from=${day(1)}&to=${day(1)}`);
  expect(tomorrow).toEqual({ status: 200, cache: "no-store", names: [] });

  for (const token of [undefined, "made-up", anonKey, `${access_token.slice(0, -4)}AAAA`]) {
    expect(await get(`${week}&full=1`, token)).toEqual({ status: 401, cache: "private, no-store", names: [] });
  }
  const full = await get(`${week}&full=1`, access_token);
  expect(full.cache).toBe("private, no-store");
  expect(full.names).toEqual(expect.arrayContaining(["Sample Quartet", "Tomorrow Session", "Nightly Residency"]));
  expect(full.names).not.toContain("Hidden Comedy Hour");

  const counts = await (await request.get("/api/shows?counts=1")).json();
  expect(counts[day(1)]).toBe(1);
  expect(counts[day(-1)]).toBeUndefined();
});

test("public previews are filtered server-side and bounded, including private searches", async ({ request }) => {
  const path = `/api/shows?preview=1&from=${day(1)}&to=${day(30)}`;
  const response = await request.get(path);
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.shows.map((s) => s.event_name)).toContain("Tomorrow Session");
  expect(body.counts[day(1)]).toBe(1);
  expect(body.shows.every((s) => s.date <= day(6))).toBeTruthy();
  for (const night of new Set(body.shows.map((s) => s.date))) {
    expect(body.shows.filter((s) => s.date === night).length).toBeLessThanOrEqual(3);
  }
  const search = await request.post(path, { data: { search: "tomorrow session" } });
  expect(search.headers()["cache-control"]).toBe("private, no-store");
  expect((await search.json()).shows.map((s) => s.event_name)).toEqual(["Tomorrow Session"]);
  expect((await request.get(path + "&options=" + encodeURIComponent(JSON.stringify({ search: "session" })))).status()).toBe(400);
  const none = await request.get(`/api/shows?preview=1&from=${day(7)}`);
  expect((await none.json()).shows).toEqual([]);
});

test("without an account tonight is open and later nights show previews", async ({ page }) => {
  await page.goto("/");
  await expect(main(page).getByRole("link", { name: "Sample Quartet" })).toBeVisible();
  await expect(google(page)).toHaveCount(0);

  await night(page, 1).click();
  await expect(page.getByRole("heading", { name: "Unlock the full lineup for tomorrow" })).toBeVisible();
  await expect(main(page).getByText("1 show matching", { exact: false }).first()).toBeVisible();
  await expect(google(page)).toBeVisible();
  await expect(page.getByText("Tomorrow Session")).toBeVisible();
  await night(page, 0).click();
  await expect(main(page).getByRole("link", { name: "Sample Quartet" })).toBeVisible();

  await page.goto("/week");
  await expect(main(page).getByText("Sample Quartet")).toBeVisible();
  await expect(main(page).getByRole("button", { name: /Sign in to see them|Unlock full lineup/ })).toHaveCount(6);
  await main(page).getByRole("button", { name: "Unlock full lineup" }).first().click();
  await expect(page.getByRole("dialog", { name: "Sign in to see every night" })).toBeVisible();

  await page.goto("/search");
  await page.getByRole("searchbox").fill("session");
  await expect(main(page).getByText("Tomorrow Session")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Search every coming night" })).toBeVisible();

  await page.goto("/open-mics-and-jams/nyc");
  await expect(main(page).getByRole("link", { name: "Sample Open Mic" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "See the rest of the week" })).toBeVisible();
  await page.goto("/worth-going-out");
  await expect(page.getByRole("heading", { name: "See a pick for every night" })).toBeVisible();
});

test("a link to a later night previews it, and a filtered link preserves its filters", async ({ page }) => {
  await page.goto(`/tonight?night=${day(1)}`);
  await expect(page.getByRole("heading", { name: "Unlock the full lineup for tomorrow" })).toBeVisible();
  await page.goto("/week?styles=jazz");
  await expect(main(page).getByText("Sample Quartet")).toBeVisible();
  await expect(main(page).getByText("Showing: Jazz.")).toBeVisible();
  await page.goto("/week?styles=classical");
  await expect(main(page).getByText("Showing: Classical.")).toBeVisible();
  // No night has any, so none is mentioned and nobody is asked to sign in for them.
  await expect(main(page).getByRole("heading", { name: "Nothing matches all of that" })).toBeVisible();
  await expect(main(page).getByText("Sample Quartet")).toHaveCount(0);
  await expect(main(page).getByRole("button", { name: /Sign in to see them|Unlock full lineup/ })).toHaveCount(0);
});

test("a show or venue page opens for everyone on any date", async ({ page }) => {
  await page.goto(`/event/${TOMORROW_SESSION}/tomorrow-session`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tomorrow Session");
  await main(page).getByRole("link", { name: "Test Club", exact: true }).click();
  await expect(main(page).getByRole("link", { name: "Tomorrow Session" })).toBeVisible();
  await page.goto(`/venue/${CLUB}/test-club?map=1`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Test Club");
});

/** Plays Google: sends the visitor straight back with `answer` added to what the site asked to have returned. */
async function playGoogle(page: Page, answer: (asked: URLSearchParams) => Record<string, string>) {
  const asked: URLSearchParams[] = [];
  await page.route("https://accounts.google.com/**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    asked.push(params);
    const back = `${params.get("redirect_uri")}?${new URLSearchParams(answer(params))}`;
    return route.fulfill({ status: 302, headers: { Location: back } });
  });
  return asked;
}

/** What the site told Google Analytics about signing in. Call countAsPerson first. */
const signInEvents = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as { dataLayer?: IArguments[] }).dataLayer ?? []).filter((a) => a[0] === "event" && /^(finish_sign_in|sign_in_cancelled|sign_in_failed)$/.test(a[1])).map((a) => a[1]),
  );
const countAsPerson = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => false });
    localStorage.setItem("backstagemap_choices", JSON.stringify({ analytics: true, recordings: false }));
  });

test("signing in with Google returns to the same night, now open", async ({ page }) => {
  await countAsPerson(page);
  const session = await newSession();
  const asked = await playGoogle(page, (p) => ({ code: "one-time", state: p.get("state")! }));
  const traded: Record<string, string>[] = [];
  await page.route("**/api/google", (route) => {
    traded.push(route.request().postDataJSON());
    return route.fulfill({ json: { token: "from-google" } });
  });
  const checked: Record<string, string>[] = [];
  await page.route("**/auth/v1/token?grant_type=id_token", (route) => {
    checked.push(route.request().postDataJSON());
    return route.fulfill({ json: session });
  });

  await page.goto("/tonight");
  await night(page, 1).click();
  await google(page).click();
  await expect(main(page).getByText("Tomorrow Session")).toBeVisible();
  await expect(page).toHaveURL("/tonight");
  await expect(page.getByRole("status").getByText("You're signed in", { exact: true })).toBeVisible();
  await expect.poll(() => signInEvents(page), "once, and only on the way back").toEqual(["finish_sign_in"]);

  const hash = (text: string, as: "hex" | "base64url") => createHash("sha256").update(text).digest(as);
  expect(asked).toHaveLength(1);
  expect(Object.fromEntries(asked[0])).toMatchObject({
    client_id: "test-client",
    redirect_uri: `${PAGES_URL}/signed-in`,
    response_type: "code",
    scope: "openid email",
    code_challenge: hash(traded[0].verifier, "base64url"),
    nonce: hash(checked[0].nonce, "hex"),
  });
  expect(traded[0]).toMatchObject({ code: "one-time", redirect: `${PAGES_URL}/signed-in` });
  expect(checked[0]).toMatchObject({ provider: "google", id_token: "from-google" });

  await page.goto("/week");
  await expect(main(page).getByText("Tomorrow Session")).toBeVisible();
  await expect(main(page).getByRole("button", { name: "Sign in to see them" })).toHaveCount(0);
});

test("changing your mind, or an answer that isn't ours, signs nobody in", async ({ page }) => {
  await countAsPerson(page);
  let sent = 0;
  await page.route("**/api/google", (route) => (sent++, route.fulfill({ json: { token: "x" } })));
  let answer: Record<string, string> = { error: "access_denied" };
  await playGoogle(page, () => answer);
  await page.goto("/week");
  const start = async () => {
    await page.getByRole("banner").getByRole("button", { name: "Sign in" }).click();
    await google(page).click();
    await expect(page).toHaveURL("/week");
    await expect(page.getByRole("banner").getByRole("button", { name: "Sign in" })).toBeVisible();
  };
  await start();
  await expect(page.getByText("Sign-in didn't work")).toHaveCount(0);
  await expect.poll(() => signInEvents(page), "changing your mind is a cancellation, not a failure").toEqual(["sign_in_cancelled"]);
  answer = { code: "stolen", state: "someone else's" };
  await start();
  await expect(page.getByRole("status").getByText("Sign-in didn't work", { exact: true })).toBeVisible();
  await expect.poll(() => signInEvents(page)).toEqual(["sign_in_failed"]);
  // Opened by hand, the address does nothing.
  await page.goto("/signed-in?code=x&state=y");
  await expect(page).toHaveURL("/");
  expect(sent).toBe(0);
});

test("signs out, and returns the later nights to previews", async ({ page }) => {
  const { user } = await signIn(page);
  await page.goto("/week");
  await expect(main(page).getByText("Tomorrow Session")).toBeVisible();
  await page.getByRole("button", { name: "Your account" }).click();
  await expect(page.getByRole("dialog").getByText(user.email!)).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(main(page).getByRole("button", { name: /Sign in to see them|Unlock full lineup/ })).toHaveCount(6);
  await expect(page.getByText("Tomorrow Session")).toBeVisible();
});

const savedInAccount = async (userId: string) =>
  (await admin.from("bookmarks").select("event_id").eq("user_id", userId).order("created_at")).data!.map((row) => row.event_id);
const savedOnDevice = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("backstagemap_bookmarks") ?? "[]").length);
const saveButton = (page: Page, name: "Save" | "Saved") => page.getByRole("button", { name, exact: true });

test("saved shows move into the account, follow it to another device, and leave with it", async ({ page, browser }) => {
  // Saved before signing in, along with one the listings no longer have.
  await page.goto(`/event/${QUARTET}/sample-quartet`);
  await saveButton(page, "Save").click();
  await expect(saveButton(page, "Saved")).toBeVisible();
  await page.goto("/saved");
  await expect(page.getByRole("heading", { name: "Keep them on every device" })).toBeVisible();
  await page.evaluate(() => {
    const shows = JSON.parse(localStorage.getItem("backstagemap_bookmarks")!);
    const gone = { ...shows[0], id: "00000000-0000-4000-8000-00000000dead", event_name: "Gone Show" };
    localStorage.setItem("backstagemap_bookmarks", JSON.stringify([...shows, gone]));
  });

  const session = await signIn(page);
  await page.goto("/saved");
  await expect(main(page).getByText("Sample Quartet")).toBeVisible();
  await expect(main(page).getByText("Kept in your account.")).toBeVisible();
  expect(await savedInAccount(session.user.id)).toEqual([QUARTET]);
  expect(await savedOnDevice(page)).toBe(1);

  const other = await (await browser.newContext({ baseURL: PAGES_URL })).newPage();
  await other.route((url) => !["localhost", "127.0.0.1"].includes(url.hostname), (route) => route.abort());
  await other.clock.setFixedTime(new Date(`${day(0)}T17:00:00Z`));
  await other.addInitScript((s) => localStorage.setItem("sb-127-auth-token", s), JSON.stringify(session));
  await other.goto("/saved");
  await expect(main(other).getByText("Sample Quartet")).toBeVisible();
  await other.goto(`/event/${TOMORROW_SESSION}/tomorrow-session`);
  await saveButton(other, "Save").click();
  await expect(saveButton(other, "Saved")).toBeVisible();
  await expect.poll(() => savedInAccount(session.user.id)).toEqual([QUARTET, TOMORROW_SESSION]);
  await other.goto("/saved");
  await other.getByRole("button", { name: "Saved: Sample Quartet" }).click();
  await expect.poll(() => savedInAccount(session.user.id)).toEqual([TOMORROW_SESSION]);
  await other.context().close();

  await page.reload();
  await expect(main(page).getByText("Tomorrow Session")).toBeVisible();
  await expect(main(page).getByText("Sample Quartet")).toHaveCount(0);
  await page.getByRole("button", { name: "Your account" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(main(page).getByText("Kept on this device.")).toBeVisible();
  await expect(main(page).getByText("Tomorrow Session")).toHaveCount(0);
  expect(await savedInAccount(session.user.id)).toEqual([TOMORROW_SESSION]);
  await admin.auth.admin.deleteUser(session.user.id);
  expect(await savedInAccount(session.user.id)).toEqual([]);
});

test("a show saved and unsaved at once stays unsaved, and a failed save says so", async ({ page }) => {
  const { user } = await signIn(page);
  await page.goto(`/event/${QUARTET}/sample-quartet`);
  await saveButton(page, "Save").click();
  await saveButton(page, "Saved").click();
  await expect(saveButton(page, "Save")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(saveButton(page, "Save")).toBeVisible();
  expect(await savedInAccount(user.id)).toEqual([]);

  await page.route("**/rest/v1/bookmarks?on_conflict*", (route) => route.fulfill({ status: 500, json: { message: "down" } }));
  await saveButton(page, "Save").click();
  await expect(page.getByRole("status").getByText("The show wasn't saved", { exact: true })).toBeVisible();
  await expect(saveButton(page, "Save")).toBeVisible();
});

test("a session the server refuses falls back to tonight", async ({ page }) => {
  await signIn(page, { access_token: `${(await newSession()).access_token.slice(0, -4)}AAAA` });
  await page.goto("/week");
  await expect(main(page).getByRole("button", { name: /Sign in to see them|Unlock full lineup/ })).toHaveCount(6);
  await expect(main(page).getByText("Sample Quartet")).toBeVisible();
});

test("deletes the account for good, and only one's own", async ({ page, request }) => {
  const other = await newSession();
  const { user } = await signIn(page);
  for (const headers of [{}, { Authorization: `Bearer ${anonKey}` }]) {
    expect((await request.delete("/api/account", { headers })).status()).toBe(401);
  }
  await page.goto("/");
  await page.getByRole("button", { name: "Your account" }).click();
  await page.getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByRole("dialog", { name: "Delete your account?" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByRole("banner").getByRole("button", { name: "Sign in" })).toBeVisible();
  expect((await admin.auth.admin.getUserById(user.id)).data.user).toBeNull();
  expect((await admin.auth.admin.getUserById(other.user.id)).data.user).not.toBeNull();
});
