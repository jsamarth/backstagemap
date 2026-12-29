import type OpenAI from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLACES, checkPlace, givesAddress, namesMusic, type Place } from "../../api/_lib/findVenues";
import { NEIGHBORHOODS } from "../../api/_lib/neighborhoods";
import { forgetRobots } from "../../api/_lib/robots";
import { EXCLUDED_VENUES } from "../../api/_lib/venueLocations";
import { getNeighborhoodFromCoords } from "@/trigger/lib/geo";

const TODAY = "2026-12-29";

describe("the list of places", () => {
  it("holds each place once, with a website, an address and the right neighborhood", () => {
    expect(new Set(PLACES.map((p) => p.id)).size).toBe(PLACES.length);
    const inCity = new Set(Object.values(NEIGHBORHOODS).flatMap((n) => Object.keys(n)));
    for (const p of PLACES) {
      expect(URL.canParse(p.url), p.url).toBe(true);
      expect(p.address, p.name).toMatch(/^\d.*, [^,]+, NY 1\d{4}$/);
      expect(inCity.has(p.neighborhood), p.neighborhood).toBe(true);
      expect(["bar", "cafe", "club", "performance_venue"]).toContain(p.type);
    }
    for (const p of PLACES.filter((_, i) => i % 50 === 0)) expect(getNeighborhoodFromCoords(p.latitude, p.longitude)).toBe(p.neighborhood);
  });

  it("starts with Casanara and leaves out venues taken off on purpose", () => {
    expect(PLACES[0]).toMatchObject({ name: "Casanara", address: "983 Fulton St, Brooklyn, NY 11238", neighborhood: "clinton_hill" });
    const names = new Set(PLACES.map((p) => p.name));
    // The first list was cut off at the harbor and had no Staten Island.
    expect(PLACES.filter((p) => p.address.includes("Staten Island")).length).toBeGreaterThan(100);
    for (const v of EXCLUDED_VENUES) expect(names.has(v.name)).toBe(false);
  });
});

describe("givesAddress", () => {
  it("matches the ways a site writes a street", () => {
    expect(givesAddress("983 Fulton St, Brooklyn, NY 11238", "Visit us: 983 Fulton Street")).toBe(true);
    expect(givesAddress("165 W 26th St, New York, NY 10001", "165 West 26th St.")).toBe(true);
    expect(givesAddress("25 Avenue A, New York, NY 10009", "25 Avenue A, NYC")).toBe(true);
    expect(givesAddress("43-12 Broadway, Astoria, NY 11103", "43-12 Broadway")).toBe(true);
  });

  it("refuses another house number or street", () => {
    expect(givesAddress("983 Fulton St, Brooklyn, NY 11238", "1983 Fulton St")).toBe(false);
    expect(givesAddress("983 Fulton St, Brooklyn, NY 11238", "983 Atlantic Ave")).toBe(false);
    expect(givesAddress("165 W 26th St, New York, NY 10001", "165 W 27th St")).toBe(false);
  });
});

it("asks a model only about pages that name music", () => {
  expect(namesMusic("Live jazz in the back on Sundays")).toBe(true);
  expect(namesMusic("Oysters, martinis and private events")).toBe(false);
});

describe("checkPlace", () => {
  const bar: Place = { ...PLACES[0], id: "x", name: "Test Bar", url: "https://testbar.com/" };
  const show = {
    event_name: "DJ Bianca", date: "2027-01-23", event_type: "dj", is_music_event: true,
    price_text: null, genre_text: null, place_text: null, when_text: "Sat, Jan 23",
  };
  let asked = 0;
  const openai = {
    chat: {
      completions: {
        create: async ({ tools }: { tools: { function: { name: string } }[] }) => {
          asked++;
          const name = tools[0].function.name;
          const args = name === "extract_events" ? { events: [show] } : { listings: [{ number: 1, kind: "dj_or_dance_party", words: "DJ" }] };
          return { choices: [{ message: { tool_calls: [{ type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] };
        },
      },
    },
  } as unknown as OpenAI;
  const filler = Array.from({ length: 8 }, (_, i) => `<p>Cocktail ${i}: gin, lime and good company.</p>`).join("");
  const serve = (pages: Record<string, string>) =>
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const body = pages[new URL(url).pathname];
      return body ? new Response(body, { headers: { "content-type": url.endsWith(".xml") ? "application/xml" : "text/html" } }) : new Response("", { status: 404 });
    }));
  beforeEach(() => {
    asked = 0;
    forgetRobots();
  });
  afterEach(() => vi.unstubAllGlobals());

  const events = `<h2>Sat, Jan 23</h2><p>DJ Bianca, 9pm</p>${filler}`;

  it("adds a bar whose events page is only in its sitemap", async () => {
    serve({ "/": `${filler}<p>983 Fulton Street</p>`, "/sitemap.xml": "<loc>https://testbar.com/events</loc>", "/events": events });
    expect(await checkPlace(openai, bar, [], TODAY)).toEqual({ verdict: "added", shows: ["2027-01-23 DJ Bianca"] });
  });

  it("doesn't add one whose site gives another address", async () => {
    serve({ "/": `${filler}<a href="/events">Events</a><p>12 Main Street, Boston</p>`, "/events": events });
    expect((await checkPlace(openai, bar, [], TODAY)).verdict).toBe("elsewhere");
  });

  it("keeps a bar that names music without a readable show as a lead, and asks nothing about one that names none", async () => {
    serve({ "/": `${filler}<p>Live jazz some nights</p>` });
    expect((await checkPlace(openai, bar, [], TODAY)).verdict).toBe("lead");
    asked = 0;
    serve({ "/": filler });
    expect((await checkPlace(openai, bar, [], TODAY)).verdict).toBe("no music");
    expect(asked).toBe(0);
  });

  it("stays away when robots.txt says so", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) =>
      url.endsWith("robots.txt") ? new Response("User-agent: *\nDisallow: /", { headers: { "content-type": "text/plain" } }) : new Response(events, { headers: { "content-type": "text/html" } })));
    expect((await checkPlace(openai, bar, [], TODAY)).verdict).toBe("unreadable");
  });
});
