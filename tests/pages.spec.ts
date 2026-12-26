import { expect, test } from "@playwright/test";
import { PAGES_URL } from "../playwright.config";

// The built site with the functions in api/ behind it, on the same sample data (supabase/seed.sql).
const CELLAR = "00000000-0000-4000-8000-0000000000a1";
const EMPTY = "00000000-0000-4000-8000-0000000000aa";

test.use({ baseURL: PAGES_URL });
test.beforeEach(async ({ page }) => {
  await page.route((url) => !["localhost", "127.0.0.1"].includes(url.hostname), (route) => route.abort());
  await page.addInitScript(() => localStorage.setItem("backstagemap_welcomed", "1"));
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

  test("addresses that don't exist say so", async ({ request }) => {
    for (const path of ["/brooklyn", "/live-music/atlantis", "/free-live-music/nyc", "/assets/old.js", `/venue/${EMPTY}/x`]) {
      expect((await request.get(path)).status(), path).toBe(404);
    }
  });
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
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Tonight on the map");
});

test("the homepage still starts the map, and a missing page says so", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("region", { name: "Shows" })).toBeVisible();
  // Every page of the app opens by itself too, not only by a click from another one.
  for (const path of ["/tonight", "/week", "/search", "/saved", "/picks", "/worth-going-out", "/open-mics-and-jams/nyc", "/tonight/jazz"]) {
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
  for (const path of ["/", show]) {
    const served = (await (await request.get(path)).text()).match(/<title>(.*?)<\/title>/)![1].replace(/&#39;/g, "'");
    await page.goto(path);
    await expect(page.getByRole("contentinfo").getByRole("link", { name: "Feedback" }), path).toBeVisible();
    await expect(page, path).toHaveTitle(served);
  }
});

test("only pages meant for search results can be indexed", async ({ request }) => {
  const robots = async (path: string) => (await request.get(path)).headers()["x-robots-tag"];
  for (const path of ["/", "/privacy", "/live-music/tonight", "/open-mics/nyc", `/venue/${CELLAR}/test-cellar`]) {
    expect(await robots(path), path).toBeUndefined();
  }
  for (const path of ["/tonight", "/tonight/jazz", "/open-mics-and-jams/nyc", "/saved", "/search"]) {
    expect(await robots(path), path).toBe("noindex");
  }
});

test("the sitemap lists pages with shows and not hidden ones", async ({ request }) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  expect(xml).toContain("/live-music/nyc</loc>");
  expect(xml).toContain("/venue/00000000-0000-4000-8000-0000000000a1/test-cellar</loc>");
  expect(xml).not.toContain("hidden-comedy-hour");
  expect(xml).not.toContain("/free-live-music");
});

test("headings stay on one line on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of ["/live-music/brooklyn", "/live-music/gowanus-red-hook", "/jam-sessions/nyc", `/venue/${CELLAR}/test-cellar`]) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    const broken = await page.locator("h2").evaluateAll((all) =>
      all.filter((h) => h.getBoundingClientRect().height > 1.5 * parseFloat(getComputedStyle(h).lineHeight)).map((h) => h.textContent),
    );
    expect(broken, path).toEqual([]);
  }
});
