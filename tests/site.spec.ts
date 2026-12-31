import { expect, test as base, type Page } from "@playwright/test";
import { signIn } from "./signIn";

// Sample venues and shows come from supabase/seed.sql.
const QUARTET = "00000000-0000-4000-8000-0000000000e1";
const OPEN_MIC = "00000000-0000-4000-8000-0000000000e4";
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
    const night = new Date(Date.now() - 3 * 3_600_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    await page.clock.setFixedTime(new Date(`${night}T17:00:00Z`));
    await use(page);
  },
});

const main = (page: Page) => page.getByRole("main");
const list = (page: Page) => page.getByRole("region", { name: "Shows" });
const isPhone = (page: Page) => page.viewportSize()!.width < 768;
const night = (page: Page, index: number) => page.getByRole("navigation", { name: "Choose a night" }).getByRole("button").nth(index);
const pin = (page: Page, name: string | RegExp) => page.locator(".maplibregl-marker").getByRole("button", { name });

const TONIGHT = ["Sample Open Mic", "Sample Headliner", "Sample Quartet", "Wrong Listing", "Sample Late Set"];

test("says what the site is for on the opening screen, with nothing in front of the map", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Live music tonight at the small spots in your neighborhood");
  await expect(page.getByRole("heading", { level: 1 })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("check with the venue before you head out")).toBeVisible();
});

test("opens on the map with tonight's shows, and leaves out hidden and past ones", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 2, name: "Tonight" })).toBeVisible();
  await expect(list(page).getByRole("listitem")).toHaveCount(TONIGHT.length);
  await expect(list(page).getByRole("listitem")).toContainText(TONIGHT);
  // The show with votes against it stays, and one with no stated price sends people to the venue.
  await expect(list(page).getByRole("listitem").filter({ hasText: "Wrong Listing" })).toContainText("Check venue for price");
  const sure = (name: string) => list(page).getByRole("listitem").filter({ hasText: name }).getByRole("img", { name: /price confidence/ });
  await expect(sure("Wrong Listing")).toHaveCount(0);
  await expect(sure("Sample Open Mic")).toHaveAccessibleName("low price confidence");
  await expect(sure("Sample Late Set")).toHaveAccessibleName("medium price confidence");
  await expect(sure("Sample Headliner")).toHaveAccessibleName("high price confidence");
});

test("times of day narrow the map and its list", async ({ page }) => {
  await page.goto("/");
  const times = page.getByRole("navigation", { name: "Time of day" });
  await expect(times.getByRole("button")).toHaveText(["All", "Afternoon", "Evening", "Late night", "Filters"]);
  for (const [time, shows] of [
    ["Afternoon", ["Sample Open Mic"]],
    ["Evening", ["Sample Headliner", "Sample Quartet", "Wrong Listing"]],
    ["Late night", ["Sample Late Set"]],
  ] as const) {
    await times.getByRole("button", { name: time }).click();
    await expect(list(page).getByRole("listitem"), time).toHaveCount(shows.length);
    await expect(list(page).getByRole("listitem"), time).toContainText([...shows]);
  }
});

test("a neighborhood opens to its venues, then a venue to its shows", async ({ page }) => {
  await page.goto("/");
  await pin(page, "Williamsburg, 2 shows").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Williamsburg");
  await expect(list(page).getByText("2 shows at 1 venue")).toBeVisible();
  await pin(page, "Test Cellar, 2 shows").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Test Cellar");
  await expect(list(page).getByRole("listitem")).toContainText(["Sample Quartet", "Sample Late Set"]);

  await page.getByRole("button", { name: "Back to Williamsburg" }).click();
  await page.getByRole("button", { name: "Show all neighborhoods" }).click();
  await expect(list(page).getByRole("listitem")).toHaveCount(TONIGHT.length);
});

test("a neighborhood also shows venues with nothing on that night", async ({ page }) => {
  await signIn(page);
  await page.goto("/");
  await night(page, 1).click();
  await expect(list(page).getByText("Tomorrow Session")).toBeVisible();
  await night(page, 0).click();
  await page.getByRole("button", { name: "Late night" }).click();
  // Test Club is in the East Village, and its next late show is another night.
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "East Village" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Show 0 shows" }).click();
  await expect(list(page).getByText("Nothing listed here")).toBeVisible();
  await pin(page, "Test Club, nothing listed this night").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Test Club");
});

test("says so when shows can't be loaded, and recovers", async ({ page }) => {
  await page.route("**/rest/v1/shows*", (route) => route.fulfill({ status: 503, json: { message: "down" } }));
  await page.goto("/");
  await expect(list(page).getByRole("alert")).toContainText("couldn't load the shows", { timeout: 20_000 });
  await expect(page.getByText(/\b0 shows|Nothing listed/)).toHaveCount(0);

  await page.unroute("**/rest/v1/shows*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(list(page).getByText("Sample Quartet")).toBeVisible();
});

test("tonight by the hour puts each show under its hour", async ({ page }) => {
  await page.goto("/tonight");
  const hour = (name: string) => main(page).locator("section").filter({ has: page.getByRole("heading", { name }) });
  await expect(hour("3 PM").getByRole("listitem")).toContainText(["Sample Open Mic"]);
  await expect(hour("8 PM").getByRole("listitem")).toContainText(["Sample Quartet", "Wrong Listing"]);
  await expect(hour("11 PM").getByRole("listitem")).toContainText(["Sample Late Set"]);
  // Hours without shows aren't there at all.
  await expect(hour("9 PM")).toHaveCount(0);
  await expect(main(page).getByText("Nothing listed")).toHaveCount(0);
});

const filterCases = [
  { option: "Bushwick", shows: ["Sample Headliner"] },
  { option: "Open mics and jams", shows: ["Sample Open Mic"] },
  { option: "Jazz", shows: ["Sample Quartet"] },
  { option: "Free", shows: ["Sample Open Mic", "Sample Quartet"] },
  { option: "Paid", shows: ["Sample Headliner", "Sample Late Set"] },
];
for (const { option, shows } of filterCases) {
  test(`filters by ${option}`, async ({ page }) => {
    await page.goto("/tonight");
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: option, exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^Show \d/ }).click();
    await expect(main(page).getByRole("listitem")).toHaveCount(shows.length);
    await expect(main(page).getByRole("listitem")).toContainText(shows);
    await page.getByRole("navigation", { name: "Filters" }).getByRole("button", { name: "All", exact: true }).click();
    await expect(main(page).getByRole("listitem")).toHaveCount(TONIGHT.length);
  });
}

const sortBy = (page: Page, label: string) => main(page).getByLabel("Sort by").selectOption({ label });
/** Beside Test Loft in Bushwick. */
const standInBushwick = async (page: Page) => {
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 40.701, longitude: -73.925 });
};
const BY_PRICE = ["Sample Open Mic", "Sample Quartet", "Sample Late Set", "Sample Headliner", "Wrong Listing"];
const BY_NAME = ["Sample Headliner", "Sample Late Set", "Sample Open Mic", "Sample Quartet", "Wrong Listing"];
const BY_DISTANCE = ["Sample Headliner", "Sample Quartet", "Sample Late Set", "Sample Open Mic", "Wrong Listing"];

test("sorts the map's list, and keeps the order on Tonight", async ({ page }) => {
  await standInBushwick(page);
  await page.goto("/");
  const shows = list(page).getByRole("listitem");
  await sortBy(page, "Price, lowest first");
  await expect(shows).toContainText(BY_PRICE);
  await sortBy(page, "Name, A to Z");
  await expect(shows).toContainText(BY_NAME);
  await sortBy(page, "Distance");
  await expect(shows).toContainText(BY_DISTANCE);
  await expect(shows.first()).toContainText("<0.1 mi away");
  await expect(main(page).getByRole("button", { name: "Near me", exact: true })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("link", { name: "Tonight", exact: true }).first().click();
  await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("Tonight, by distance");
  await expect(main(page).getByRole("listitem")).toContainText(BY_DISTANCE);
  await sortBy(page, "Time");
  await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("Tonight, by the hour");
  await expect(main(page).getByRole("heading", { name: "8 PM" })).toBeVisible();
});

test("a neighborhood's shows can be sorted too", async ({ page }) => {
  await page.goto("/");
  await pin(page, /^Williamsburg/).click();
  await expect(main(page).getByRole("heading", { level: 2, name: "Test Cellar" })).toBeVisible();
  await sortBy(page, "Name, A to Z");
  await expect(list(page).getByRole("listitem").filter({ hasText: "Sample" })).toContainText(["Sample Late Set", "Sample Quartet"]);
  await sortBy(page, "Time");
  await expect(list(page).getByRole("listitem").filter({ hasText: "Sample" })).toContainText(["Sample Quartet", "Sample Late Set"]);
  await sortBy(page, "Venue");
  await expect(main(page).getByRole("heading", { level: 2, name: "Test Cellar" })).toBeVisible();
});

test("keeps the old order when the visitor doesn't share their location", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_, fail) => fail!({ code: 1 } as GeolocationPositionError);
  });
  await page.goto("/");
  await sortBy(page, "Distance");
  await expect(page.getByText("Location access denied", { exact: true })).toBeVisible();
  await expect(main(page).getByLabel("Sort by")).toHaveValue("");
  await expect(list(page).getByRole("listitem")).toContainText(TONIGHT);
});

test("sorts each night of the week, search and saved shows", async ({ page }) => {
  await page.goto("/week");
  await sortBy(page, "Name, A to Z");
  await expect(main(page).locator("section").first().getByRole("listitem")).toContainText(BY_NAME);
  await page.getByRole("link", { name: "Search" }).first().click();
  await page.getByRole("searchbox").fill("sample");
  const found = main(page).getByRole("region", { name: "Shows" }).getByRole("listitem");
  await expect(found).toContainText(BY_NAME.slice(0, 4));
  await sortBy(page, "Price, lowest first");
  await expect(found).toContainText(BY_PRICE.slice(0, 4));
  for (const name of ["Sample Headliner", "Sample Open Mic"]) await found.filter({ hasText: name }).getByRole("button", { name: /^Save/ }).click();
  await page.goto("/saved");
  await expect(main(page).getByRole("listitem")).toContainText(["Sample Open Mic", "Sample Headliner"]);
  await sortBy(page, "Name, A to Z");
  await expect(main(page).getByRole("listitem")).toContainText(["Sample Headliner", "Sample Open Mic"]);
});

test("a link opens the map with its filters on, says so, and keeps the ad's tags", async ({ page }) => {
  await page.goto("/?night=tonight&styles=jazz,metal,pop,roots,world,indie,hiphop,classical,live&utm_medium=cpc&utm_term=live%20music");
  await expect(main(page).getByText("Hiding: Electronic / dance, Open mics and jams.")).toBeInViewport({ ratio: 1 });
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  await expect(list(page).getByRole("listitem")).toContainText(["Sample Headliner", "Sample Quartet"]);
  expect(page.url()).toContain("utm_medium=cpc&utm_term=live%20music");

  await main(page).getByRole("button", { name: "Clear", exact: true }).click();
  await expect(list(page).getByRole("listitem")).toHaveCount(TONIGHT.length);
  await expect(main(page).getByText("Hiding:")).toHaveCount(0);
});

test("a link opens the lists with its filters on", async ({ page }) => {
  await signIn(page);
  await page.goto("/tonight?styles=jam&prices=free");
  await expect(main(page).getByText("Showing: Open mics and jams, Free.")).toBeVisible();
  await expect(main(page).getByRole("listitem")).toHaveCount(1);
  await page.goto("/week?styles=jam");
  await expect(main(page).getByText("Showing: Open mics and jams.")).toBeVisible();
  await expect(main(page).getByRole("listitem")).toContainText(["Sample Open Mic", "Tomorrow Session"]);
  // Days without any aren't there.
  await expect(main(page).getByRole("button", { name: "Open this night" })).toHaveCount(2);
  // A link nothing fits drops its filters, so these are picked by hand.
  await page.goto("/week?styles=jazz");
  await page.getByRole("button", { name: /^Filters/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Bushwick", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Show 0 shows" }).click();
  await expect(main(page).getByText("No show this week fits every filter you picked.")).toBeVisible();
  await main(page).getByRole("button", { name: "Clear filters" }).click();
  await expect(main(page).getByRole("button", { name: "Open this night" })).toHaveCount(7);
});

for (const path of ["/", "/tonight"]) {
  test(`a link to ${path} never opens on an empty night`, async ({ page }) => {
    await signIn(page);
    // By 9 PM the only open mic of the night is over.
    const now = await page.evaluate(() => Date.now());
    await page.clock.setFixedTime(new Date(now + 9 * 3_600_000));
    await page.goto(`${path}?styles=jam`);
    await expect(main(page).getByRole("listitem")).toHaveCount(1);
    await expect(main(page).getByRole("listitem")).toContainText("Tomorrow Session");
    await expect(main(page).getByText("None tonight. This is the next night.")).toBeVisible();

    // Changing something keeps the visitor on the night they are looking at.
    if (path === "/") await main(page).getByRole("button", { name: "Clear", exact: true }).click();
    else await page.getByRole("navigation", { name: "Filters" }).getByRole("button", { name: "All", exact: true }).click();
    await expect(night(page, 1)).toHaveAttribute("aria-pressed", "true");
    await expect(main(page).getByText("None tonight")).toHaveCount(0);

    await page.goto(`${path}?styles=classical`);
    await expect(main(page).getByText("None listed soon, so here's everything.")).toBeVisible();
    await expect(main(page).getByRole("listitem").first()).toBeVisible();
  });
}

test("this week, search and the open mics page list the right shows", async ({ page }) => {
  await signIn(page);
  await page.goto("/week");
  await expect(main(page).getByText("Tomorrow Session")).toBeVisible();

  await page.goto("/search");
  await page.getByRole("searchbox").fill("headliner");
  await expect(main(page).getByRole("listitem")).toContainText(["Sample Headliner"]);
  await expect(main(page).getByRole("listitem")).toHaveCount(1);

  await page.goto("/open-mics-and-jams/nyc");
  await expect(main(page).getByRole("listitem").filter({ hasText: /Sample|Session/ })).toContainText(["Sample Open Mic", "Tomorrow Session"]);
});

test("saves a show, keeps it after a reload, bases picks on it, and removes it", async ({ page }) => {
  await page.goto(`/event/${QUARTET}/sample-quartet`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeVisible();

  await page.goto("/picks");
  await expect(page.getByRole("heading", { name: "Because you saved Sample Quartet" })).toBeVisible();
  await page.goto("/saved");
  await page.getByRole("button", { name: "Saved: Sample Quartet" }).click();
  await expect(main(page).getByText("Nothing saved yet.", { exact: false })).toBeVisible();
});

test("a shared link opens its show", async ({ page }) => {
  await page.goto(`/event/${QUARTET}/sample-quartet`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sample Quartet");
  await expect(main(page).getByText("8 PM & 10:30 PM")).toBeVisible();
  // The venue's own description stays off the page.
  await expect(page.getByText("A made-up jazz set.")).toHaveCount(0);
  await main(page).getByRole("article").getByRole("link", { name: "Test Cellar", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/venue/${CELLAR}/test-cellar`));
  await expect(page.getByText("2 upcoming shows")).toBeVisible();
});

test("a show's page names a real genre, or none", async ({ page }) => {
  for (const [id, genre] of [[QUARTET, "Jazz"], [OPEN_MIC, null]] as const) {
    await page.goto(`/event/${id}`);
    await expect(page.getByRole("term").filter({ hasText: "Price" })).toBeVisible();
    await expect(page.getByRole("term").filter({ hasText: "Genre" })).toHaveCount(genre ? 1 : 0);
    if (genre) await expect(page.getByRole("definition").filter({ hasText: new RegExp(`^${genre}$`) })).toBeVisible();
    else await expect(page.getByRole("definition").filter({ hasText: /^Open mic$/ })).toBeVisible();
  }
});

test("asks to correct or remove a show's listing", async ({ page }) => {
  await page.goto(`/event/${QUARTET}/sample-quartet`);
  await page.getByRole("button", { name: "Correct or remove this listing" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByText("Sample Quartet at Test Cellar", { exact: false })).toBeVisible();
  await form.getByLabel("Name").fill("Test Venue");
  await form.getByLabel("Email").fill("venue@example.com");
  await form.getByLabel("Message").fill("Please take this down.");
  await form.getByRole("button", { name: "Send request" }).click();
  await expect(page.getByRole("status").getByText("Thanks, got it.")).toBeVisible();
});

test("the privacy page links to the listing form", async ({ page }) => {
  await page.goto("/privacy");
  await page.getByRole("link", { name: "send us a request" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Correct or remove a listing" })).toBeVisible();
});

test("a link to a hidden show goes back to the map", async ({ page }) => {
  await page.goto(`/event/${HIDDEN}/hidden-comedy-hour`);
  await expect(page).toHaveURL("/");
  await expect(page.getByText("Event not found", { exact: true })).toBeVisible();
});

test("shows music links for a confirmed performer", async ({ page }) => {
  await page.goto("/tonight");
  await main(page).getByRole("link", { name: /Sample Headliner/ }).click();
  await expect(page.getByRole("link", { name: /Spotify/ })).toHaveAttribute("href", "https://open.spotify.com/artist/sample");
});

test("offers no music link for a night without a named act", async ({ page }) => {
  await page.goto("/tonight");
  const answered = page.waitForResponse((r) => r.url().includes("event_performers"));
  await main(page).getByRole("link", { name: /Sample Open Mic/ }).click();
  expect(await (await answered).json()).toHaveLength(1);
  await expect(page.getByText("Type", { exact: true })).toBeVisible();
  await expect(page.getByText("Listen", { exact: true })).toHaveCount(0);
});

test("sends feedback", async ({ page }) => {
  await page.goto("/feedback");
  await page.getByLabel("Name").fill("Test Visitor");
  await page.getByLabel("Email").fill("visitor@example.com");
  await page.getByLabel("Message").fill("Sent by the browser tests.");
  await page.getByRole("button", { name: "Send feedback" }).click();
  await expect(page.getByRole("status").getByText("Thanks, got it.")).toBeVisible();
});

test("the theme switch is remembered", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
});

test("the lines under page titles don't break", async ({ page }) => {
  for (const path of ["/tonight?styles=jam", "/week?styles=jam", "/open-mics-and-jams/nyc", "/tonight/jazz", "/worth-going-out", "/picks", "/saved", "/feedback", "/privacy"]) {
    await page.goto(path);
    const lead = main(page).locator("h1 + p");
    await expect(lead).not.toContainText("Loading");
    // Phones give each sentence its own line; elsewhere they share one.
    for (const part of isPhone(page) ? await lead.locator("> span").all() : [lead]) {
      const lines = await part.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
      expect(lines, `${path}: ${await part.textContent()}`).toBe(1);
    }
  }
});

test("the Filters button is never cut off", async ({ page }) => {
  for (const path of ["/", "/tonight?styles=jazz", "/week?styles=classical,jazz&prices=free"]) {
    await page.goto(path);
    const button = page.getByRole("main").getByRole("button", { name: /^Filters/ });
    for (const width of [360, 390, 768, 900, 1024, 1270]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(button, `${path} at ${width}`).toBeInViewport({ ratio: 1 });
    }
  }
});

test("no page scrolls sideways on a small phone", async ({ page }) => {
  test.skip(!isPhone(page), "phones only");
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ["/", "/tonight", "/week", "/search", "/venues", "/worth-going-out", "/feedback", `/event/${QUARTET}/x`, `/venue/${CELLAR}/x`]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(320);
  }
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

test("the header fits at every width", async ({ page }) => {
  await page.goto("/tonight");
  const header = page.getByRole("banner");
  for (const width of [320, 375, 420, 768, 820, 1023, 1024, 1100, 1280, 1400]) {
    await page.setViewportSize({ width, height: 700 });
    const boxes = await header.locator("img, nav a, button, a[href='/search'], a[href='/saved']").evaluateAll((all) =>
      all.map((el) => el.getBoundingClientRect()).filter((box) => box.width > 0).map(({ left, right }) => ({ left, right })),
    );
    expect(boxes[0].right - boxes[0].left, `logo at ${width}`).toBe(32);
    for (const [i, box] of boxes.entries()) {
      expect(box.right, `item ${i} at ${width}`).toBeLessThanOrEqual(boxes[i + 1]?.left ?? width - 16);
    }
  }
});

test("counts a visit once, and only after a real action", async ({ page }) => {
  await signIn(page);
  const sent = await watchCounter(page);
  // Clicks "Tomorrow" from a script, as a simple bot would. Not page.evaluate: that acts as a real gesture.
  await page.addInitScript(() => {
    if (sessionStorage.getItem("scripted")) return;
    const timer = setInterval(() => {
      const tomorrow = document.querySelector<HTMLButtonElement>("nav[aria-label='Choose a night'] button[aria-pressed=false]");
      if (!tomorrow) return;
      clearInterval(timer);
      sessionStorage.setItem("scripted", "1");
      tomorrow.click();
    }, 50);
  });
  await page.goto("/");
  await expect(list(page).getByText("Tomorrow Session")).toBeVisible();
  await page.waitForTimeout(300);
  expect(sent, "loading the page or a scripted click is not an action").toEqual([]);

  await night(page, 2).click();
  await night(page, 0).click();
  await list(page).getByText("Sample Quartet").click();
  const click = page.waitForRequest("**/rpc/increment_source_url_click");
  await page.getByRole("link", { name: "Venue listing" }).click();
  await click;
  const once = [
    { p_action: "filter", p_new_visit: true },
    { p_action: "show", p_new_visit: false },
    { p_action: "ticket", p_new_visit: false },
  ];
  await expect.poll(() => sent).toEqual(once);

  await page.goto("/");
  await night(page, 1).click();
  await page.waitForTimeout(300);
  expect(sent, "a second visit the same day adds nothing").toEqual(once);

  await page.evaluate(() =>
    localStorage.setItem("backstagemap_visit", JSON.stringify({ day: "2020-01-01", actions: ["filter"] })),
  );
  await night(page, 2).click();
  await expect.poll(() => sent.at(-1), "a new day is a new visit").toEqual({ p_action: "filter", p_new_visit: true });
});

/** What the site handed to Google Analytics, whose own script the tests can't load. */
const toldGoogle = (page: Page) =>
  page.evaluate(() => ((window as unknown as { dataLayer?: IArguments[] }).dataLayer ?? []).map((a) => Array.from(a)));
const choose = (page: Page, analytics: boolean, recordings: boolean) =>
  page.addInitScript(
    (choices) => localStorage.setItem("backstagemap_choices", choices),
    JSON.stringify({ analytics, recordings }),
  );

test("tells Google Analytics where visitors go and get stuck", async ({ page }) => {
  await signIn(page);
  await watchCounter(page);
  await choose(page, true, false);
  const events = async () => (await toldGoogle(page)).filter(([kind, name]) => kind === "event" &&
    ["change_date", "open_show", "save_show", "unsave_show", "meaningful_action", "activated", "search_empty"].includes(String(name)));
  await page.goto("/");
  await night(page, 1).click();
  await list(page).getByText("Tomorrow Session").click();
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.getByRole("button", { name: "Saved", exact: true }).first().click();
  await expect
    .poll(async () => (await events()).map(([, name]) => name))
    .toEqual(["change_date", "open_show", "save_show", "meaningful_action", "activated", "unsave_show"]);

  await page.getByRole("link", { name: "Search" }).first().click();
  await page.getByRole("searchbox").pressSequentially("private@example.com", { delay: 30 });
  await expect.poll(async () => (await events()).slice(6), "once, after the typing stops").toMatchObject([
    ["event", "search_empty", { origin_screen: "search", result_count: 0, query_length: 19 }],
  ]);
  expect(JSON.stringify(await toldGoogle(page))).not.toContain("private@example.com");
  const pageViews = (await toldGoogle(page)).filter(([kind, name]) => kind === "event" && name === "page_view");
  expect(pageViews.map((view) => (view[2] as {origin_screen: string}).origin_screen)).toEqual(["map", "event", "search"]);
});

test("counts moving the map, but not opening it", async ({ page }) => {
  const sent = await watchCounter(page);
  await page.goto("/");
  await expect(pin(page, "Williamsburg, 2 shows")).toBeVisible();
  await page.waitForTimeout(1000);
  expect(sent, "the map sets itself up without anyone touching it").toEqual([]);

  const map = (await page.locator(".maplibregl-canvas").boundingBox())!;
  const [x, y] = [map.x + 40, map.y + 60];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y + 60, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => sent).toEqual([{ p_action: "map", p_new_visit: true }]);
});

test("doesn't count automated browsers or a browser that opted out", async ({ page }) => {
  const sent = await watchCounter(page, false);
  await page.goto("/");
  await night(page, 1).click();
  await page.waitForTimeout(300);
  expect(sent, "automated").toEqual([]);

  await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  await page.goto("/?count=off");
  await expect(page.getByText("Visits from this browser aren't counted", { exact: true })).toBeVisible();
  await expect(page).toHaveURL("/");
  await choose(page, true, true);
  await page.goto("/");
  await night(page, 1).click();
  await page.waitForTimeout(300);
  expect(sent, "opted out").toEqual([]);
  expect(await toldGoogle(page), "opted out of Google Analytics").toEqual([]);

  await page.goto("/?count=on");
  await night(page, 1).click();
  await expect.poll(() => sent).toEqual([{ p_action: "filter", p_new_visit: true }]);
});

const panel = (page: Page) => page.getByRole("region", { name: "Cookies and recordings" });

/** Collects requests for the scripts that need a yes. */
function watchTags(page: Page) {
  const asked: string[] = [];
  page.on("request", (r) => {
    const { hostname } = new URL(r.url());
    if (["www.clarity.ms", "www.googletagmanager.com"].includes(hostname)) asked.push(hostname);
  });
  return asked;
}

test("asks on arrival, and loads nothing unless accepted", async ({ page }) => {
  await signIn(page);
  const tags = watchTags(page);
  await watchCounter(page);
  await page.goto("/");
  await expect(panel(page)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeInViewport({ ratio: 1 });
  await night(page, 1).click();
  await expect(list(page).getByText("Tomorrow Session"), "the page works without an answer").toBeVisible();
  expect(tags, "no answer").toEqual([]);

  await panel(page).getByRole("button", { name: "Reject all" }).click();
  await page.reload();
  await expect(list(page).getByText("Sample Quartet")).toBeVisible();
  await expect(panel(page), "asked once").toHaveCount(0);
  expect(tags, "rejected").toEqual([]);
});

test("accepting all starts both, and choices can be changed later", async ({ page }) => {
  const tags = watchTags(page);
  await watchCounter(page);
  // The ad's tags have to survive moving to another page before the answer.
  await page.goto("/?utm_source=google&utm_medium=cpc&utm_campaign=test&utm_term=jazz");
  await list(page).getByText("Sample Quartet").click();
  await panel(page).getByRole("button", { name: "Accept all" }).click();
  await expect.poll(() => [...tags].sort()).toEqual(["www.clarity.ms", "www.googletagmanager.com"]);
  expect((await toldGoogle(page)).find(([kind]) => kind === "config")).toEqual([
    "config",
    "G-V19YG451YT",
    expect.objectContaining({ campaign_source: "google", campaign_medium: "cpc", campaign_name: "other", send_page_view: false }),
  ]);

  expect(JSON.stringify(await toldGoogle(page))).not.toContain("campaign_term");
  await page.goto("/privacy");
  await page.context().addCookies([{ name: "_ga", value: "x", url: page.url() }]);
  await expect.poll(() => tags.length, "both start again on a new page").toBe(4);
  tags.length = 0;
  await page.getByRole("button", { name: "Change your choices" }).click();
  await expect(panel(page).getByLabel("Analytics cookies")).toBeChecked();
  await panel(page).getByLabel("Analytics cookies").uncheck();
  await panel(page).getByRole("button", { name: "Save" }).click();
  await expect.poll(() => tags, "starts afresh with recordings only").toEqual(["www.clarity.ms"]);
  expect((await page.context().cookies()).map((c) => c.name)).not.toContain("_ga");
});

test("choosing one leaves the other off", async ({ page }) => {
  const tags = watchTags(page);
  await watchCounter(page);
  await page.goto("/");
  await panel(page).getByRole("button", { name: "Choose" }).click();
  await expect(panel(page).getByLabel("Recordings")).not.toBeChecked();
  await panel(page).getByLabel("Analytics cookies").check();
  await panel(page).getByRole("button", { name: "Save" }).click();
  await expect.poll(() => tags).toEqual(["www.googletagmanager.com"]);
  await expect(panel(page)).toHaveCount(0);
});

/** Pretends the visitor's address is in this country. Without it the country is unknown. */
const from = (page: Page, country: string) => page.route("**/api/country", (route) => route.fulfill({ body: country }));

test("in the US, Google Analytics is on and only recordings are asked about", async ({ page }) => {
  const tags = watchTags(page);
  await watchCounter(page);
  await from(page, "US");
  await page.goto("/");
  await expect.poll(() => tags, "before any answer").toEqual(["www.googletagmanager.com"]);
  await expect(panel(page)).toContainText("We use Google Analytics cookies on all visits from the US.");
  await expect(panel(page).getByRole("button")).toHaveText(["Allow recording", "Don't record"]);

  await panel(page).getByRole("button", { name: "Don't record" }).click();
  await page.goto("/privacy");
  await expect.poll(() => tags, "still on, without recordings").toEqual(Array(2).fill("www.googletagmanager.com"));
  await page.getByRole("button", { name: "Change your choices" }).click();
  await panel(page).getByRole("button", { name: "Allow recording" }).click();
  await expect.poll(() => tags.at(-1)).toBe("www.clarity.ms");

  // The one way out it offers has to work, cookies included.
  await page.context().addCookies([{ name: "_ga", value: "x", url: page.url() }]);
  tags.length = 0;
  await page.getByRole("link", { name: "opening this link" }).click();
  await expect(page.getByText("Visits from this browser aren't counted", { exact: true })).toBeVisible();
  await page.goto("/");
  await expect(list(page).getByText("Sample Quartet")).toBeVisible();
  expect(tags).toEqual([]);
  expect((await page.context().cookies()).map((c) => c.name)).not.toContain("_ga");
});

test("outside the US and Europe, Google Analytics is on until turned off", async ({ page }) => {
  const tags = watchTags(page);
  await watchCounter(page);
  await from(page, "IN");
  await page.goto("/");
  await expect.poll(() => tags, "before any answer").toEqual(["www.googletagmanager.com"]);
  await panel(page).getByRole("button", { name: "Choose" }).click();
  await expect(panel(page).getByLabel("Analytics cookies")).toBeChecked();
  await expect(panel(page).getByLabel("Recordings")).not.toBeChecked();
  await panel(page).getByLabel("Analytics cookies").uncheck();
  tags.length = 0;
  await panel(page).getByRole("button", { name: "Save" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(list(page).getByText("Sample Quartet")).toBeVisible();
  await page.goto("/privacy");
  await expect(page.getByRole("button", { name: "Change your choices" })).toBeVisible();
  await page.waitForTimeout(300);
  expect(tags, "a no stands").toEqual([]);
});

test("someone who answered in the US is asked about analytics in Europe", async ({ page }) => {
  const tags = watchTags(page);
  await watchCounter(page);
  await page.addInitScript(() => localStorage.setItem("backstagemap_choices", JSON.stringify({ recordings: false })));
  await from(page, "FR");
  await page.goto("/");
  await expect(panel(page).getByRole("button", { name: "Reject all" })).toBeVisible();
  expect(tags).toEqual([]);
});

test("never asks a browser that signals no, or opted out", async ({ page }) => {
  const tags = watchTags(page);
  await from(page, "US");
  await watchCounter(page);
  await page.goto("/?count=off");
  await expect(list(page).getByText("Sample Quartet")).toBeVisible();
  await page.goto("/");
  await expect(list(page).getByText("Sample Quartet")).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem("backstagemap_dont_count"));
  await page.addInitScript(() => Object.defineProperty(navigator, "globalPrivacyControl", { get: () => true }));
  await page.goto("/");
  await expect(list(page).getByText("Sample Quartet")).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
  expect(tags).toEqual([]);
});

test("search keeps its words through going back, but out of the address", async ({ page }) => {
  await page.goto("/search");
  await page.getByRole("searchbox").fill("Quartet");
  await page.getByRole("link", { name: /Sample Quartet/ }).click();
  await expect(page).toHaveURL(/\/event\//);
  await page.goBack();
  await expect(page.getByRole("searchbox")).toHaveValue("Quartet");
  expect(page.url()).not.toContain("Quartet");
});

test("counts an ad's arrival on the app's own pages, and nothing the visitor didn't do", async ({ page }) => {
  const sent = await watchCounter(page);
  const steps: Array<{ p_step: string; p_campaign: string }> = [];
  await page.route("**/rpc/record_ad_visit", (route) => {
    steps.push(route.request().postDataJSON());
    return route.fulfill({ status: 204 });
  });
  for (const path of ["/", "/week", "/tonight"]) {
    await page.goto(`${path}?utm_source=producthunt&utm_medium=referral&utm_campaign=launch`);
    await expect(page.getByRole("link", { name: /Sample Quartet/ }).first()).toBeVisible();
    expect(steps, path).toEqual([{ p_step: "arrived", p_campaign: "producthunt_launch" }]);
    await page.evaluate(() => sessionStorage.clear());
    steps.length = 0;
  }
  expect(sent).toEqual([]);
});

test("a venue's page and search name a show that repeats once, with its dates", async ({ page }) => {
  await signIn(page);
  await page.goto("/venue/00000000-0000-4000-8000-0000000000a4/test-club");
  const row = page.getByRole("listitem").filter({ hasText: "Nightly Residency" });
  await expect(row).toHaveCount(1);
  await row.getByText(/^Every night, listed until/).click();
  await expect(row.getByRole("listitem")).toHaveCount(12);

  // Each date is still a page of its own, which leads to the others.
  await row.getByRole("listitem").getByRole("link").first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Nightly Residency" })).toBeVisible();
  await expect(page.getByText(/^Every night, listed until/)).toBeVisible();

  await page.goto("/search");
  await page.getByRole("searchbox").fill("residency");
  await expect(page.getByRole("heading", { name: "1 upcoming show" })).toBeVisible();
});
