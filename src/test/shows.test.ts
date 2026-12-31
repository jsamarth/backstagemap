import { describe, expect, it } from "vitest";
import shapes from "@/data/areas.json";
import { areaName } from "@/lib/areas";
import { makeSample } from "@/lib/sampleData";
import { areaCounts, byVenue, genreLabel, hourColumns, isAt, matches, NO_FILTERS, searchShows, styleLabel, stylesOf, typeLabel } from "@/lib/shows";
import type { EventWithVenue } from "@/types";
import { getNeighborhoodFromCoords } from "@/trigger/lib/geo";

let nextId = 0;
const show = (more: Partial<EventWithVenue> = {}, neighborhood: string | null = "east_village", venue = "Test Cellar") =>
  ({
    id: `e-${nextId++}`,
    venue_id: venue,
    event_name: "Sample Quartet",
    artist_name: null,
    date: "2026-12-25",
    time_start: "20:00:00",
    event_type: "live_band",
    price_type: "free",
    price_confidence: null,
    genres: [],
    later_times: [],
    venues: { id: venue, name: venue, address: "1 Test St, Brooklyn, NY", neighborhood },
    ...more,
  }) as EventWithVenue;

describe("times of day", () => {
  it("splits the day at 6 PM and 11 PM, with the small hours as late night", () => {
    const at = (t: string) => (["afternoon", "evening", "late_night"] as const).filter((k) => isAt(show({ time_start: t }), k));
    expect(at("17:59:00")).toEqual(["afternoon"]);
    expect(at("18:00:00")).toEqual(["evening"]);
    expect(at("23:00:00")).toEqual(["late_night"]);
    expect(at("01:00:00")).toEqual(["late_night"]);
  });

  it("counts later sets, and leaves out shows with no time", () => {
    expect(isAt(show({ later_times: ["23:30"] }), "late_night")).toBe(true);
    expect(isAt(show({ time_start: null }), "evening")).toBe(false);
  });

  it("puts every show in one column", () => {
    const shows = ["14:00:00", "18:30:00", "22:00:00", "23:30:00", "01:00:00", null].map((time_start) => show({ time_start }));
    const { columns, untimed } = hourColumns(shows);
    expect(columns.map((c) => [c.hour, c.shows.length])).toEqual([[14, 1], [18, 1], [22, 1], [23, 2]]);
    expect(untimed).toHaveLength(1);
  });

  it("opens a time of day at its first hour with a show", () => {
    const { columns } = hourColumns([show({ time_start: "19:30:00" }), show({ time_start: "20:00:00" })]);
    expect(columns.map((c) => [c.hour, c.opens])).toEqual([[19, "evening"], [20, undefined]]);
    expect(hourColumns([show({ time_start: null })]).columns).toEqual([]);
  });
});

describe("filters", () => {
  it("treats an unlisted price as neither free nor paid", () => {
    const unlisted = show({ price_type: null });
    expect(matches(unlisted, { ...NO_FILTERS, prices: ["free"] })).toBe(false);
    expect(matches(unlisted, { ...NO_FILTERS, prices: ["paid"] })).toBe(false);
    expect(matches(unlisted, NO_FILTERS)).toBe(true);
  });

  it("counts a show as its one most likely genre, and a DJ night as dance too", () => {
    expect(stylesOf(show({ genres: ["metal", "rock"] }))).toEqual(["metal"]);
    expect(stylesOf(show({ genres: ["hip_hop"], event_type: "dj" }))).toEqual(["hiphop", "dj"]);
    expect(stylesOf(show({ genres: ["jazz"], event_type: "jam_session" }))).toEqual(["jazz", "jam"]);
    expect(stylesOf(show())).toEqual(["live"]);
    expect(genreLabel(show({ genres: ["metal"] }))).toBe("Metal");
    expect(genreLabel(show())).toBeNull();
    expect(styleLabel(show({ genres: ["electronic"], event_type: "dj" }))).toBe("DJ, Electronic");
    expect(styleLabel(show())).toBe("Live music");
  });

  it("keeps the kind of night apart from its genre", () => {
    const openMic = show({ event_type: "open_mic" });
    expect([typeLabel(openMic), genreLabel(openMic)]).toEqual(["Open mic", null]);
    const records = show({ event_name: "Listening session: Anita O'Day", genres: ["jazz"] });
    expect([typeLabel(records), genreLabel(records)]).toEqual(["Listening session", "Jazz"]);
    expect(typeLabel(show({ genres: ["rock"] }))).toBeNull();
  });

  it("finds shows by style and by neighborhood", () => {
    const jazz = show({ genres: ["jazz"] }, "bushwick_(west)");
    expect(matches(jazz, { ...NO_FILTERS, styles: ["jazz"], areas: ["Bushwick"] })).toBe(true);
    expect(matches(jazz, { ...NO_FILTERS, areas: ["East Village"] })).toBe(false);
  });
});

describe("the map's numbers", () => {
  it("joins the halves of a neighborhood, and skips unknown ones", () => {
    const shows = [show({}, "bushwick_(west)"), show({}, "bushwick_(east)"), show(), show({}, null)];
    expect(areaCounts(shows)).toEqual([["Bushwick", 2], ["East Village", 1]]);
  });

  it("lists the busiest venue first", () => {
    const shows = [show({}, "east_village", "A"), show({}, "east_village", "B"), show({}, "east_village", "B")];
    expect(byVenue(shows).map((g) => [g.venue.name, g.shows.length])).toEqual([["B", 2], ["A", 1]]);
  });
});

describe("search", () => {
  it("ignores accents and looks at venues, neighborhoods and styles", () => {
    const e = show({ genres: ["jazz"] }, "park_slope", "Barb\u00e8s");
    expect(searchShows([e], "barbes")).toEqual([e]);
    expect(searchShows([e], "jazz park slope")).toEqual([e]);
    expect(searchShows([e], "jazz bushwick")).toEqual([]);
    expect(searchShows([e], " ")).toEqual([]);
  });
});

describe("made-up listings for previews", () => {
  const { venues, shows } = makeSample("2026-12-25");

  it("puts every venue inside the neighborhood it names, and the map has a shape for it", () => {
    const drawn = new Set(shapes.features.map((f) => f.properties.name));
    for (const v of venues) {
      expect(areaName(getNeighborhoodFromCoords(v.latitude, v.longitude)!), v.name).toBe(areaName(v.neighborhood!));
      expect(drawn, v.name).toContain(areaName(v.neighborhood!));
    }
  });

  it("has something on tonight", () => {
    expect(shows.filter((e) => e.date === "2026-12-25").length).toBeGreaterThan(20);
  });
});
