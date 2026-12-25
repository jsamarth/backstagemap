import { expect, test as base, type Page } from "@playwright/test";

// Sample venues and shows come from supabase/seed.sql.
const QUARTET = "00000000-0000-4000-8000-0000000000e1";
const HIDDEN = "00000000-0000-4000-8000-0000000000e5";
const CELLAR = "00000000-0000-4000-8000-0000000000a1";

const test = base.extend({
  page: async ({ page }, use) => {
    // Nothing leaves this machine: the map gets a blank background, other outside calls are dropped.
    await page.route(
      (url) => !["localhost", "127.0.0.1"].includes(url.hostname),
      (route) =>
        route.request().url().includes("tiles.openfreemap.org/styles/")
          ? route.fulfill({
              json: {
                version: 8,
                sources: {},
                layers: [{ id: "background", type: "background", paint: { "background-color": "#111827" } }],
              },
            })
          : route.abort(),
    );
    // The site drops shows that are over, so the page's clock stays at noon on the seed's date.
    const night = new Date(Date.now() - 4 * 3_600_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    await page.clock.setFixedTime(new Date(`${night}T17:00:00Z`));
    await page.addInitScript(() => localStorage.setItem("backstagemap_welcomed", "1"));
    await use(page);
  },
});

const list = (page: Page) => page.getByRole("region", { name: "Shows" });
const isPhone = (page: Page) => page.viewportSize()!.width < 768;
// Panels are rendered twice (side panel and bottom sheet), with one hidden by screen size.
const visible = (page: Page, text: string | RegExp) => page.getByText(text).filter({ visible: true });

async function openSite(page: Page, path = "/") {
  await page.goto(path);
  // The splash dialog closes itself after two seconds and blocks clicks until then.
  await expect(page.getByRole("dialog")).toBeHidden();
}

async function showMapOnly(page: Page) {
  await page.getByRole("button", { name: isPhone(page) ? "Map" : "Hide list", exact: true }).click();
}

async function pickFilter(page: Page, icon: string, option: string) {
  await page.locator(`button:has(svg.lucide-${icon})`).first().click();
  await page.getByRole("dialog").getByText(option, { exact: true }).click();
  await page.keyboard.press("Escape");
}

test("welcomes a first-time visitor", async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem("backstagemap_welcomed"));
  await page.goto("/");
  await page.getByRole("button", { name: "Got it" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(list(page)).toBeVisible();
});

test("opens on tonight's shows and leaves out hidden and past ones", async ({ page }) => {
  await openSite(page);
  await expect(list(page).getByRole("heading")).toHaveText("5 shows tonight");
  await expect(list(page).getByRole("listitem")).toContainText([
    "Sample Open Mic",
    "Sample Headliner",
    "Sample Quartet",
    "Wrong Listing",
    "Sample Late Set",
  ]);
});

test("keeps a show listed however many \"not accurate\" votes it gets", async ({ page }) => {
  await openSite(page);
  await expect(list(page).getByText("Wrong Listing")).toBeVisible();
});

test("says so when shows can't be loaded, and recovers", async ({ page }) => {
  await page.route("**/rest/v1/events*", (route) => route.fulfill({ status: 503, json: { message: "down" } }));
  await openSite(page);
  await expect(list(page).getByRole("alert")).toContainText("couldn't load the shows", { timeout: 20_000 });
  await expect(page.getByText(/0 shows|No shows listed/)).toHaveCount(0);

  await page.unroute("**/rest/v1/events*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(list(page).getByText("Sample Quartet")).toBeVisible();
});

test("date chips change the list", async ({ page }) => {
  await openSite(page);
  await page.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await expect(list(page).getByText("Tomorrow Session")).toBeVisible();
  await expect(list(page).getByText("Sample Quartet")).toHaveCount(0);
  await page.getByRole("button", { name: "Any date", exact: true }).click();
  await expect(list(page).getByRole("heading")).toHaveText("19 upcoming shows");
});

const filterCases = [
  { icon: "map-pin", option: "Bushwick", shows: ["Sample Headliner"] },
  { icon: "clock", option: "Late Night (11pm+)", shows: ["Sample Late Set"] },
  { icon: "music", option: "Open mic / jam", shows: ["Sample Open Mic"] },
  { icon: "dollar-sign", option: "Free", shows: ["Sample Open Mic", "Sample Quartet"] },
];
for (const { icon, option, shows } of filterCases) {
  test(`filters by ${option}`, async ({ page }) => {
    await openSite(page);
    await pickFilter(page, icon, option);
    await expect(list(page).getByRole("listitem")).toHaveCount(shows.length);
    await expect(list(page).getByRole("listitem")).toContainText(shows);
  });
}

test("quick filters narrow the list in one tap", async ({ page }) => {
  await openSite(page);
  const chips = list(page).getByRole("group", { name: "Quick filters" });
  // Only genres that tonight's shows have are offered.
  await expect(chips.getByRole("button")).toHaveText(["Free", "Open mics & jams", "Electronic", "Indie", "Jazz", "Rock"]);

  await chips.getByRole("button", { name: "Jazz" }).click();
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
  await expect(list(page).getByRole("listitem")).toContainText("8 PM & 10:30 PM");
  await chips.getByRole("button", { name: "Rock" }).click();
  await expect(list(page).getByRole("listitem")).toContainText(["Sample Headliner", "Sample Quartet"]);

  await chips.getByRole("button", { name: "Free" }).click();
  await expect(list(page).getByRole("listitem")).toContainText(["Sample Quartet"]);
  await page.locator("button:has(svg.lucide-rotate-ccw)").click();
  await expect(list(page).getByRole("listitem")).toHaveCount(5);

  await chips.getByRole("button", { name: "Open mics & jams" }).click();
  await expect(list(page).getByRole("listitem")).toContainText(["Sample Open Mic"]);
});

test("says when a price isn't listed", async ({ page }) => {
  await openSite(page);
  await expect(list(page).getByRole("listitem").filter({ hasText: "Wrong Listing" })).toContainText("Price not listed");
});

test("a map pin opens its venue, then a show", async ({ page }) => {
  await openSite(page);
  await showMapOnly(page);
  await expect(page.locator(".maplibregl-marker")).toHaveCount(4);
  await page.getByTitle("Test Cellar").click();
  await expect(page).toHaveURL(new RegExp(`/venue/${CELLAR}/test-cellar`));
  await expect(visible(page, "2 upcoming events")).toBeVisible();
  await visible(page, "Sample Late Set").first().click();
  await expect(visible(page, "Cover · $10")).toBeVisible();
});

test("saves a show, keeps it after a reload, and removes it", async ({ page }) => {
  await openSite(page);
  await list(page).getByText("Sample Quartet").click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeVisible();

  await openSite(page);
  await page.locator("button:has(svg.lucide-bookmark)").first().click();
  const saved = page.getByRole("heading", { name: "Saved Events" }).filter({ visible: true }).locator("../..");
  await expect(saved.getByText("Sample Quartet")).toBeVisible();
  await saved.locator("button:has(svg.lucide-bookmark)").click();
  await expect(saved.getByText("No saved events yet.")).toBeVisible();
});

test("a shared link opens its show", async ({ page }) => {
  await openSite(page, `/event/${QUARTET}/sample-quartet`);
  await expect(visible(page, "Sample Quartet").first()).toBeVisible();
  // The venue's own description stays off the page.
  await expect(page.getByText("A made-up jazz set.")).toHaveCount(0);
});

test("asks to correct or remove a show's listing", async ({ page }) => {
  await openSite(page, `/event/${QUARTET}/sample-quartet`);
  await visible(page, "Correct or remove this listing").click();
  const form = page.getByRole("dialog");
  await expect(form.getByText("Sample Quartet at Test Cellar", { exact: false })).toBeVisible();
  await form.getByPlaceholder("Name").fill("Test Venue");
  await form.getByPlaceholder("Email").fill("venue@example.com");
  await form.getByPlaceholder("What should we change or remove?").fill("Please take this down.");
  await form.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByText("Your request has been received.", { exact: true })).toBeVisible();
});

test("the privacy page links to the listing form", async ({ page }) => {
  await openSite(page, "/privacy");
  await page.getByRole("link", { name: "send us a request" }).click();
  await expect(page.getByRole("dialog").getByText("Correct or remove a listing")).toBeVisible();
});

test("a link to a hidden show goes back to the map", async ({ page }) => {
  await openSite(page, `/event/${HIDDEN}/hidden-comedy-hour`);
  await expect(page).toHaveURL("/");
  await expect(page.getByText("Event not found", { exact: true })).toBeVisible();
});

test("shows music links for a confirmed performer", async ({ page }) => {
  await openSite(page);
  await list(page).getByText("Sample Headliner").click();
  await expect(page.getByRole("link", { name: /Spotify/ }).filter({ visible: true })).toHaveAttribute(
    "href",
    "https://open.spotify.com/artist/sample",
  );
});

test("sends feedback", async ({ page }) => {
  await openSite(page);
  await page.locator("button:has(svg.lucide-message-square)").click();
  await page.getByPlaceholder("Name").fill("Test Visitor");
  await page.getByPlaceholder("Email").fill("visitor@example.com");
  await page.getByPlaceholder("Your thoughts…").fill("Sent by the browser tests.");
  await page.getByRole("button", { name: "Send feedback" }).click();
  await expect(page.getByText("Your feedback has been received.", { exact: true })).toBeVisible();
});

type Counted = { p_action: string; p_new_visit: boolean };

/** Lets the counter treat the test browser as a person, and collects what it sends. */
async function watchCounter(page: Page, human = true): Promise<Counted[]> {
  const sent: Counted[] = [];
  if (human) await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  await page.route("**/rest/v1/rpc/record_human_action", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  return sent;
}

test("counts a visit once, and only after a real action", async ({ page }) => {
  const sent = await watchCounter(page);
  // Clicks "Tomorrow" from a script, as a simple bot would. Not page.evaluate: that acts as a real gesture.
  await page.addInitScript(() => {
    if (sessionStorage.getItem("scripted")) return;
    const timer = setInterval(() => {
      const tomorrow = document.querySelector<HTMLButtonElement>("button[aria-pressed=false]");
      if (!tomorrow) return;
      clearInterval(timer);
      sessionStorage.setItem("scripted", "1");
      tomorrow.click();
    }, 50);
  });
  await openSite(page);
  await expect(list(page).getByText("Tomorrow Session")).toBeVisible();
  await page.waitForTimeout(300);
  expect(sent, "loading the page or a scripted click is not an action").toEqual([]);

  await page.getByRole("button", { name: "Any date", exact: true }).click();
  await page.getByRole("button", { name: "Tonight", exact: true }).click();
  await list(page).getByText("Sample Quartet").click();
  const click = page.waitForRequest("**/rpc/increment_source_url_click");
  await page.getByRole("link", { name: "Source" }).filter({ visible: true }).click();
  await click;
  const once = [
    { p_action: "filter", p_new_visit: true },
    { p_action: "show", p_new_visit: false },
    { p_action: "ticket", p_new_visit: false },
  ];
  await expect.poll(() => sent).toEqual(once);

  await openSite(page);
  await page.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await page.waitForTimeout(300);
  expect(sent, "a second visit the same day adds nothing").toEqual(once);

  await page.evaluate(() =>
    localStorage.setItem("backstagemap_visit", JSON.stringify({ day: "2020-01-01", actions: ["filter"] })),
  );
  await page.getByRole("button", { name: "Any date", exact: true }).click();
  await expect.poll(() => sent.at(-1), "a new day is a new visit").toEqual({ p_action: "filter", p_new_visit: true });
});

test("counts moving the map, but not when the site moves it", async ({ page }) => {
  const sent = await watchCounter(page);
  await openSite(page, `/event/${QUARTET}/sample-quartet`);
  await page.waitForTimeout(2000);
  expect(sent, "a shared link flies to its venue by itself").toEqual([]);

  await openSite(page);
  await showMapOnly(page);
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.down();
  await page.mouse.move(width / 2 + 80, height / 2 + 60, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => sent).toEqual([{ p_action: "map", p_new_visit: true }]);
});

test("doesn't count automated browsers or a browser that opted out", async ({ page }) => {
  const sent = await watchCounter(page, false);
  await openSite(page);
  await page.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await page.waitForTimeout(300);
  expect(sent, "automated").toEqual([]);

  await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  await openSite(page, "/?count=off");
  await expect(page.getByText("Visits from this browser aren't counted", { exact: true })).toBeVisible();
  await expect(page).toHaveURL("/");
  await openSite(page);
  await page.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await page.waitForTimeout(300);
  expect(sent, "opted out").toEqual([]);

  await openSite(page, "/?count=on");
  await page.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await expect.poll(() => sent).toEqual([{ p_action: "filter", p_new_visit: true }]);
});
