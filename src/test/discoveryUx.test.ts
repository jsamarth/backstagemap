import { describe, expect, it } from "vitest";
import { makeCalendarEvent } from "@/lib/calendar";
import { makeSample } from "@/lib/sampleData";
import { knownPrice } from "@/lib/eventFormat";
import { distanceMiles } from "@/lib/distances";
import { featureShows, isAnotherDate, matches, NO_FILTERS, picksFor, seedFrom } from "@/lib/shows";
import type { EventWithVenue } from "@/types";

function event(partial: Partial<EventWithVenue> = {}, venue = "1", lat = 40.715, lng = -73.957): EventWithVenue {
  return {
    id: `show-${venue}`, venue_id: venue, recurring_id: null,
    event_name: `Band ${venue}`, artist_name: null, date: "2026-12-30", time_start: "20:00:00",
    time_end: null, later_times: null, event_type: "live_band", genres: ["jazz"],
    price_type: "free", price_amount: null, price_confidence: "high", source_url: "https://example.com/listing",
    hidden_reason: null, venues: { id: venue, name: `Venue ${venue}`, address: "123 Sample St, New York", neighborhood: "williamsburg", latitude: lat, longitude: lng, website_url: "https://example.com" },
    ...partial,
  };
}

describe("discovery highlights", () => {
  it("counts required purchases as paid, not free entry, even if admission is free", () => {
    const free = { ...NO_FILTERS, prices: ["free" as const] };
    const paid = { ...NO_FILTERS, prices: ["paid" as const] };
    const minimum = event({ minimum_spend_required: true, minimum_spend_amount: 20 });
    const unknown = event({ price_type: null });
    expect(matches(event(), free)).toBe(true);
    expect(matches(minimum, free)).toBe(false);
    expect(matches(minimum, paid)).toBe(true);
    expect(matches(event({ price_type: null, minimum_spend_required: true }), paid)).toBe(true);
    expect(matches(unknown, paid)).toBe(false);
  });

  it("ships known and unknown required minimum examples only in the sample", () => {
    const examples = makeSample("2026-12-30").shows.filter((e) => e.date === "2026-12-30" && e.minimum_spend_required);
    expect(examples).toHaveLength(3);
    expect(examples.map(knownPrice)).toContain("Free entry · $20 minimum");
    expect(examples.map(knownPrice)).toContain("Free entry · Purchase minimum");
    expect(examples.every((e) => !matches(e, { ...NO_FILTERS, prices: ["free"] }))).toBe(true);
  });
  it("prefers actionable listings and chooses distinct venues", () => {
    const first = event();
    const sameVenue = event({ id: "same" });
    const untimed = event({ time_start: null }, "2");
    const weaker = event({ price_type: null, price_confidence: null, genres: [] }, "3");
    expect(featureShows([untimed, first, sameVenue, weaker], 3)).toEqual([first, weaker]);
  });
  it("ranks similar local shows instead of sending somebody across the city", () => {
    const seed = seedFrom(event(), "saved");
    const otherDate = event({ id: "repeat", date: "2027-01-04" });
    const distant = event({
      venues: { ...event({}, "3").venues, neighborhood: "washington_heights_(north)", latitude: 40.86, longitude: -73.93 },
    }, "3");
    const local = event({}, "2");
    const old = event({ date: "2026-12-24" }, "4");
    const [result] = picksFor([seed], [distant, old, local, otherDate], 3, new Date("2026-12-29T17:00:00Z"));
    expect(result.shows).toContain(local);
    expect(result.shows).toContain(otherDate);
    expect(result.shows).not.toContain(distant);
    expect(result.shows).not.toContain(old);
    expect(isAnotherDate(otherDate, seed)).toBe(true);
    expect(isAnotherDate(local, seed)).toBe(false);
  });
  it("computes a true geographic distance instead of a neighborhood label", () => {
    expect(distanceMiles({ latitude: 40.7, longitude: -73.95 }, { latitude: 40.7, longitude: -73.95 })).toBe(0);
    expect(distanceMiles({ latitude: 40.7, longitude: -73.95 }, { latitude: 40.71, longitude: -73.95 })).toBeCloseTo(.69, 1);
  });
});

describe("calendar downloads", () => {
  const stamp = new Date("2026-12-29T17:00:00Z");
  it("uses New York wall time, not device time, and crosses midnight correctly", () => {
    const ics = makeCalendarEvent(event({ event_name: "Jazz, blues; music", time_start: "23:30:00", time_end: "01:00:00" }), stamp);
    expect(ics).toContain("DTSTART:20261231T043000Z");
    expect(ics).toContain("DTEND:20261231T060000Z");
    expect(ics).toContain("SUMMARY:Jazz\\, blues\\; music");
    expect(ics).toContain("DTSTAMP:20261229T170000Z");
  });
  it("accounts for summer time and doesn't invent an end", () => {
    const ics = makeCalendarEvent(event({ date: "2027-07-01", time_start: "20:00" }), stamp);
    expect(ics).toContain("DTSTART:20270702T000000Z");
    expect(ics).not.toContain("DTEND:");
  });
  it("uses an all-day reminder with an explicit warning when the venue did not list a start", () => {
    const ics = makeCalendarEvent(event({ time_start: null }), stamp);
    expect(ics).toContain("DTSTART;VALUE=DATE:20261230");
    expect(ics).toContain("DTEND;VALUE=DATE:20261231");
    expect(ics).toContain("Start time not listed");
  });
});
