import { describe, expect, it } from "vitest";
import { isMusicVenue, isQuietArea, prioritizeVenues } from "../../api/_lib/musicVenues";

const venue = (name: string, last_scraped_at: string | null, extracted_at: string | null = null) => ({
  name,
  last_scraped_at,
  extracted_at,
});

describe("isMusicVenue", () => {
  it("ignores case, accents and punctuation", () => {
    expect(isMusicVenue("Baby’s All Right")).toBe(true);
    expect(isMusicVenue("the mercury lounge")).toBe(true);
    expect(isMusicVenue("Trans Pecos")).toBe(true);
    expect(isMusicVenue("Death & Co East Village")).toBe(false);
  });
});

describe("prioritizeVenues", () => {
  it("puts music venues first, then new venues, then ones that were read before, then the rest", () => {
    const order = prioritizeVenues([
      venue("Unreadable Bar", "2026-01-01T00:00:00Z"),
      venue("New Bar", null),
      venue("Readable Bar", "2026-01-01T00:00:00Z", "2026-01-01T00:00:00Z"),
      venue("Elsewhere", "2026-12-20T00:00:00Z"),
    ]).map((v) => v.name);
    expect(order).toEqual(["Elsewhere", "New Bar", "Readable Bar", "Unreadable Bar"]);
  });

  it("puts bars that have shows ahead of bars that had none, even when they waited less", () => {
    const order = prioritizeVenues([
      { ...venue("Empty Bar", "2026-12-20T00:00:00Z", "2026-06-01T00:00:00Z"), scrape_status: "no_events" },
      { ...venue("Birds", "2026-12-25T00:00:00Z", "2026-12-25T00:00:00Z"), scrape_status: "extracted" },
    ]).map((v) => v.name);
    expect(order).toEqual(["Birds", "Empty Bar"]);
  });

  it("takes the longest-waiting venue first within a group, never-scraped ones before all", () => {
    const order = prioritizeVenues([
      venue("Baby's All Right", "2026-11-09T00:00:00Z"),
      venue("The Mercury Lounge", "2026-05-17T00:00:00+00:00"),
      venue("Terminal 5", null),
    ]).map((v) => v.name);
    expect(order).toEqual(["Terminal 5", "The Mercury Lounge", "Baby's All Right"]);
  });
});

describe("isQuietArea", () => {
  it("knows Queens, Staten Island, the Bronx and Greenpoint by postal code", () => {
    const quiet = ["3 Hyatt St, Staten Island, NY 10301", "438 E 163rd St, Bronx, NY 10451", "31-06 Broadway, New York, NY 11106", "85-09 Northern Blvd, Flushing, NY 11370", "261 Driggs Ave, Brooklyn, NY 11222"];
    expect(quiet.every(isQuietArea)).toBe(true);
    expect(["66 N 6th St, Brooklyn, NY 11249", "11301 Broadway, New York, NY 10002", null].some(isQuietArea)).toBe(false);
  });
});
