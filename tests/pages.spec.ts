import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { PAGES_URL } from "../playwright.config";
import { localSupabase } from "./localSupabase";

// The built site with the functions in api/ behind it, on the same sample data (supabase/seed.sql).
const CELLAR = "00000000-0000-4000-8000-0000000000a1";
const EMPTY = "00000000-0000-4000-8000-0000000000aa";

test.use({ baseURL: PAGES_URL });
test.beforeEach(async ({ page }) => {
  await page.route((url) => !["localhost", "127.0.0.1"].includes(url.hostname), (route) => route.abort());
  // The site drops shows that are over, so the page's clock stays at noon on the seed's date.
  const night = new Date(Date.now() - 3 * 3_600_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  await page.clock.setFixedTime(new Date(`${night}T17:00:00Z`));
});

test.describe("without JavaScript, as many crawlers read it", () => {
  test.use({ javaScriptEnabled: false });

  test("the homepage lists tonight's shows", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Live music in New York City");
    await expect(page.getByRole("link", { name: "Sample Quartet" })).toBeVisible();
    await expect(page.getByText("Hidden Comedy Hour")).toHaveCount(0);
  });

  test("a topic page lists its shows and leads to them", async ({ page }) => {
    await page.goto("/live-music/brooklyn");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Live music in Brooklyn");
    await expect(page.getByText(/^BackstageMap lists 3 shows in Brooklyn tonight/)).toBeVisible();
    await page.getByRole("link", { name: "Sample Headliner" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sample Headliner");
  });

  test("the list of venues leads to each one, also when its next show is after tonight", async ({ page, request }) => {
    await page.goto("/venues");
    await expect(page.getByText(/^BackstageMap lists \d+ live music venues in New York City/)).toBeVisible();
    await page.getByRole("link", { name: "Test Cellar" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Test Cellar");
    const listed = (await (await request.get("/api/listing?venues=1")).json()) as { name: string }[];
    expect(listed.map((v) => v.name)).toEqual(expect.arrayContaining(["Test Cafe", "Test Cellar", "Test Club", "Test Loft"]));
  });

  test("addresses that don't exist say so", async ({ request }) => {
    for (const path of ["/brooklyn", "/live-music/atlantis", "/free-live-music/nyc", "/assets/old.js", `/venue/${EMPTY}/x`]) {
      expect((await request.get(path)).status(), path).toBe(404);
    }
  });
});

test("Share gives a short link that opens the show and says it was shared", async ({ page, request }) => {
  const { url, serviceRoleKey } = localSupabase();
  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false } });
  // The sample shows with fixed ids all start alike, so take one with a real id.
  const { data: show } = await admin.from("events").select("id").eq("event_name", "Nightly Residency").order("date").limit(1).single();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => void Object.assign(window, { copied: text }) } });
  });
  await page.goto(`/event/${show!.id}/nightly-residency`);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  const link = await page.evaluate(() => (window as unknown as { copied: string }).copied);
  expect(link).toMatch(/\/s\/[0-9a-z]{8}$/);

  await page.goto(link);
  await expect(page).toHaveURL(`/event/${show!.id}/nightly-residency?utm_source=share&utm_medium=link`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nightly Residency");
  // Search engines are told the full address, without the tags.
  expect(await (await request.get(link)).text()).toContain(`<link rel="canonical" href="https://www.backstagemap.com/event/${show!.id}/nightly-residency" />`);

  for (const path of ["/s/zzzzzzzz", "/s/00000001", "/s/abc"]) expect((await request.get(path)).status(), path).toBe(404);
});

test("a short topic address opens the whole city", async ({ page }) => {
  await page.goto("/open-mics");
  await expect(page).toHaveURL("/open-mics/nyc");
});

test("a venue page opens the venue on the map", async ({ page }) => {
  await page.goto(`/venue/${CELLAR}/test-cellar`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Test Cellar");
  await page.getByRole("link", { name: "Open the map" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Test Cellar");
  await expect(page.getByRole("button", { name: /^Back to / })).toBeVisible();
  await expect(page.getByRole("region", { name: "Shows" }).getByRole("link", { name: "Sample Quartet" })).toBeVisible();
  await page.getByRole("button", { name: /^Back to / }).click();
  await page.getByRole("button", { name: "Show all neighborhoods" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Live music tonight at the small spots");
});

test("Save and Follow on a venue page carry over to the app", async ({ page }) => {
  await page.goto(`/venue/${CELLAR}/test-cellar`);
  const save = page.getByRole("button", { name: "Save this show" });
  await expect(save).toHaveAttribute("aria-pressed", "false");
  await save.click();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toHaveAttribute("aria-pressed", "true");
  // It says so only once it is kept.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("backstagemap_bookmarks") ?? "[]").length)).toBe(1);
  await page.getByRole("button", { name: "Follow this venue" }).click();
  await expect(page.getByRole("button", { name: "Following" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Following" })).toBeVisible();

  // The followed venue's next show comes first on the home screen.
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Venues you follow" }).getByRole("link", { name: "Sample Quartet" })).toBeVisible();
  await page.goto("/saved");
  await expect(page.getByRole("link", { name: "Sample Quartet" })).toBeVisible();
  await page.getByRole("button", { name: "Follow Test Cellar" }).click();
  await expect(page.getByRole("heading", { name: "Venues you follow" })).toHaveCount(0);
});

test("a show that can't be saved from a venue page says so", async ({ page }) => {
  await page.route("**/api/listing?show=*", (route) => route.fulfill({ status: 503, json: {} }));
  await page.goto(`/venue/${CELLAR}/test-cellar`);
  await page.getByRole("button", { name: "Save this show" }).click();
  await expect(page.getByRole("alert")).toContainText("wasn't saved");
  await expect(page.getByRole("button", { name: "Save this show" })).toHaveAttribute("aria-pressed", "false");
});

test("the homepage still starts the map, and a missing page says so", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Shows" })).toBeVisible();
  // Every page of the app opens by itself too, not only by a click from another one.
  for (const path of ["/tonight", "/week", "/search", "/saved", "/picks", "/worth-going-out", "/venues", "/open-mics-and-jams/nyc", "/tonight/jazz"]) {
    expect((await page.goto(path))!.status(), path).toBe(200);
    await expect(page.getByRole("heading", { level: 1 }), path).toBeVisible();
    await expect(page.getByText("This one's over"), path).toHaveCount(0);
  }
  await page.goto("/");
  await page.getByRole("link", { name: "All pages" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Live music in NYC");
  await page.goto("/brooklyn");
  await expect(page.getByRole("heading", { name: "This one's over" })).toBeVisible();
});

test("the app's lists come from the answer visitors share", async ({ page, request }) => {
  const direct: string[] = [];
  page.on("request", (r) => r.url().includes("/rest/v1/shows") && direct.push(r.url()));
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Shows" }).getByRole("link", { name: "Sample Quartet" })).toBeVisible();
  await page.goto("/search");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(direct).toEqual([]);

  const today = new Date(Date.now() - 3 * 3_600_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const res = await request.get(`/api/shows?from=${today}&to=${today}`);
  expect(res.headers()["cache-control"]).toContain("stale-if-error");
  const shows = (await res.json()) as Record<string, unknown>[];
  expect(shows.map((s) => s.event_name)).toContain("Sample Quartet");
  expect(shows.map((s) => s.event_name)).not.toContain("Hidden Comedy Hour");
  expect(shows.every((s) => s.date === today && !("description" in s))).toBe(true);

  for (const query of ["", "?from=yesterday", "?from=2020-01-01", `?from=${today}&to=x`]) {
    const bad = await request.get(`/api/shows${query}`);
    expect(bad.status(), query).toBe(400);
    expect(bad.headers()["cache-control"], query).toBe("no-store");
  }
});

test("says so when the shared shows can't be loaded, and recovers", async ({ page }) => {
  await page.route("**/api/shows*", (route) => route.fulfill({ status: 503, json: { error: "down" } }));
  await page.goto("/");
  const list = page.getByRole("region", { name: "Shows" });
  await expect(list.getByRole("alert")).toContainText("couldn't load the shows", { timeout: 20_000 });
  await page.unroute("**/api/shows*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(list.getByRole("link", { name: "Sample Quartet" })).toBeVisible();
});

test("counts a person opening a show from a plain page", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  await page.goto("/live-music/tonight");
  const counted = page.waitForRequest("**/rpc/record_human_action");
  await page.getByRole("link", { name: "Sample Quartet" }).click();
  expect((await counted).postDataJSON()).toEqual({ p_action: "show", p_new_visit: true });
});

test("search engines read the same title before and after the app starts", async ({ page, request }) => {
  await page.goto("/live-music/tonight");
  const show = (await page.getByRole("link", { name: "Sample Quartet" }).getAttribute("href"))!;
  for (const path of ["/", "/venues", show]) {
    const served = (await (await request.get(path)).text()).match(/<title>(.*?)<\/title>/)![1].replace(/&#39;/g, "'");
    await page.goto(path);
    await expect(page.getByRole("contentinfo").getByRole("link", { name: "Feedback" }), path).toBeVisible();
    await expect(page, path).toHaveTitle(served);
  }
});

test("only pages meant for search results can be indexed", async ({ request }) => {
  const robots = async (path: string) => (await request.get(path)).headers()["x-robots-tag"];
  for (const path of ["/", "/privacy", "/venues", "/live-music/tonight", "/open-mics/nyc", `/venue/${CELLAR}/test-cellar`]) {
    expect(await robots(path), path).toBeUndefined();
  }
  for (const path of ["/tonight", "/tonight/jazz", "/open-mics-and-jams/nyc", "/saved", "/search"]) {
    expect(await robots(path), path).toBe("noindex");
  }
});

test("the sitemap lists pages with shows and not hidden ones", async ({ request }) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  expect(xml).toContain("/venues</loc>");
  expect(xml).toContain("/live-music/nyc</loc>");
  expect(xml).toContain("/venue/00000000-0000-4000-8000-0000000000a1/test-cellar</loc>");
  expect(xml).not.toContain("hidden-comedy-hour");
  expect(xml).not.toContain("/free-live-music");
});

test("a venue with nothing coming up has a page but isn't in the sitemap", async ({ request }) => {
  const { url, serviceRoleKey } = localSupabase();
  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false } });
  const { data, error } = await admin
    .from("venues")
    .insert({ name: "Quiet Room", address: "9 Sample St, New York, NY", venue_type: "bar", latitude: 40.75, longitude: -73.98 })
    .select("id")
    .single();
  expect(error).toBeNull();
  try {
    const page = await request.get(`/venue/${data!.id}/quiet-room`);
    expect(page.status()).toBe(200);
    expect(await page.text()).not.toContain('content="noindex"');
    expect(await (await request.get("/sitemap.xml")).text()).not.toContain("quiet-room");
  } finally {
    await admin.from("venues").delete().eq("id", data!.id);
  }
});

test("search finds a venue that has nothing on tonight, and a row's venue name opens its page", async ({ page }) => {
  const { url, serviceRoleKey } = localSupabase();
  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false } });
  const { data: venue } = await admin
    .from("venues")
    .insert({ name: "Café Mañana", address: "9 Sample St, New York, NY", venue_type: "bar", latitude: 40.75, longitude: -73.98 })
    .select("id")
    .single();
  const date = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const { error } = await admin.from("events").insert({ venue_id: venue!.id, event_name: "Later Show", date, time_start: "20:00", event_type: "live_band" });
  expect(error).toBeNull();
  try {
    await page.goto("/search");
    await page.getByRole("searchbox").fill("cafe manana");
    await page.getByRole("link", { name: "Café Mañana" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Café Mañana");
    await expect(page.getByRole("link", { name: "Later Show" })).toBeVisible();
  } finally {
    await admin.from("venues").delete().eq("id", venue!.id);
  }

  await page.goto("/");
  const row = page.getByRole("region", { name: "Shows" }).getByRole("listitem").filter({ hasText: "Sample Quartet" });
  await row.getByRole("link", { name: "Test Cellar" }).click();
  await expect(page).toHaveURL(new RegExp(`/venue/${CELLAR}/`));
  await page.goBack();
  // Anywhere else in the row still opens the show.
  await row.getByText("8 PM & 10:30 PM").click({ force: true });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sample Quartet");
});

test("headings stay on one line on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of ["/venues", "/live-music/brooklyn", "/live-music/gowanus-red-hook", "/jam-sessions/nyc", `/venue/${CELLAR}/test-cellar`]) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    const broken = await page.locator("h2").evaluateAll((all) =>
      all.filter((h) => h.getBoundingClientRect().height > 1.5 * parseFloat(getComputedStyle(h).lineHeight)).map((h) => h.textContent),
    );
    expect(broken, path).toEqual([]);
  }
});

test("the plain pages ask about cookies too", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  await page.goto("/live-music/tonight?utm_source=google");
  const panel = page.getByRole("region", { name: "Cookies and recordings" });
  const google = page.waitForRequest("https://www.googletagmanager.com/**");
  await panel.getByRole("button", { name: "Accept all" }).click();
  await google;
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(panel, "answered once for the whole site").toHaveCount(0);
});

test.describe("from the US", () => {
  test.use({ extraHTTPHeaders: { "x-vercel-ip-country": "US" } });

  test("the plain pages start Google Analytics without an answer", async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
    const google = page.waitForRequest("https://www.googletagmanager.com/**");
    await page.goto("/live-music/tonight");
    await google;
    await expect(page.getByRole("button", { name: "Allow recording" })).toBeVisible();
  });
});

test("follows a visit from an ad across pages, whatever the cookie answer", async ({ page }) => {
  const steps: string[] = [];
  await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  await page.route("**/rpc/record_ad_visit", (route) => {
    const { p_step, p_campaign } = route.request().postDataJSON();
    expect(p_campaign).toBe("jams_test_1");
    steps.push(p_step);
    return route.fulfill({ status: 204 });
  });
  await page.goto("/live-music/tonight");
  await page.waitForTimeout(300);
  expect(steps, "not from an ad").toEqual([]);

  await page.goto("/live-music/tonight?utm_source=google&utm_medium=cpc&utm_campaign=jams_test_1");
  await page.getByRole("button", { name: "Reject all" }).click();
  await page.getByRole("link", { name: "Sample Quartet" }).click();
  await page.getByRole("link", { name: "Venue listing" }).click();
  await expect.poll(() => steps).toEqual(["arrived", "show", "ticket", "activated"]);

  await page.evaluate(() => {
    const visit = JSON.parse(sessionStorage.getItem("backstagemap_ad_visit")!);
    sessionStorage.setItem("backstagemap_ad_visit", JSON.stringify({ ...visit, seconds: 28 }));
  });
  await expect.poll(() => steps.at(-1)).toBe("stayed_30s");
});

test("a list that doesn't load is reported, and the health check gives the number", async ({ page, request }) => {
  const errors = async () => (await (await request.get("/api/health")).json()).browserErrorsLastDay;
  expect(await errors()).toEqual(expect.any(Number));

  await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  await page.route("**/api/shows?**", (route) => route.fulfill({ status: 500, body: "down" }));
  const report = page.waitForRequest("**/rpc/record_browser_error");
  await page.goto("/tonight");
  expect((await report).postDataJSON()).toEqual({ p_message: "The shows didn't load", p_place: "", p_page: "/tonight" });
  await expect(page.getByRole("heading", { name: "We couldn't load the shows" })).toBeVisible();
  await expect.poll(errors).toBeGreaterThan(0);
});
