import { describe, expect, it } from "vitest";
import { buildVenuesPage } from "@api/_lib/pages";
import { findVenues, venuesByArea, venuesOf } from "@api/_lib/venueList";

const NOW = new Date("2026-12-25T22:00:00Z"); // 5 PM in New York
const venue = (name: string, neighborhood: string | null, address = "1 Test St, New York, NY 10001") => ({ id: name, name, address, neighborhood });
const show = (venues: ReturnType<typeof venue>, date = "2026-12-25", more = {}) => ({
  event_name: "Quartet", date, time_start: "20:00:00", time_end: null, later_times: null, hidden_reason: null, venues, ...more,
});
const bell = venue("The Bell House", "carroll_gardens_cobble_hill_gowanus_red_hook");
const barbes = venue("Barbès", "park_slope");
const attic = venue("Attic", null);

describe("the list of venues", () => {
  it("has each venue once, with its next show, and sorts without The", () => {
    const list = venuesOf([show(bell, "2026-12-30"), show(bell, "2026-12-28"), show(barbes), show(attic, "2027-02-01")], NOW);
    expect(list.map((v) => [v.name, v.next])).toEqual([["Attic", "2027-02-01"], ["Barbès", "2026-12-25"], ["The Bell House", "2026-12-28"]]);
  });

  it("skips shows that are over, hidden or not shows", () => {
    const shows = [show(bell, "2026-12-25", { time_start: "11:00:00" }), show(barbes, "2026-12-25", { hidden_reason: "Vetting: quiz" }), show(attic, "2026-12-28", { event_name: "$1 Wing Mondays" })];
    expect(venuesOf(shows, NOW)).toEqual([]);
  });

  it("groups by borough and neighborhood, and finds names without accents", () => {
    const list = venuesOf([show(bell), show(barbes), show(attic)], NOW);
    expect(venuesByArea(list).map((b) => [b.borough, b.count])).toEqual([["Manhattan", 1], ["Brooklyn", 2]]);
    expect(findVenues(list, "barbes").map((v) => v.name)).toEqual(["Barbès"]);
    expect(findVenues(list, "house bell").map((v) => v.name)).toEqual(["The Bell House"]);
    expect(findVenues(list, " ")).toEqual([]);
  });

  it("links to every venue in plain HTML", () => {
    const page = buildVenuesPage(venuesOf([show(bell), show(barbes), show(attic)], NOW), "2026-12-25");
    expect(page.body).toContain("lists 3 live music venues in New York City with shows coming up: 1 in Manhattan and 2 in Brooklyn.");
    expect(page.body).toContain('href="/venue/The Bell House/the-bell-house"');
    expect(page.canonical).toBe("https://www.backstagemap.com/venues");
  });
});
