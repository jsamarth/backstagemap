import { describe, expect, it } from "vitest";
import { nycToday, nycTonight } from "@/lib/dates";
import { countShows, nightName, priceConfidence, priceLabel, sortEvents, timesLabel } from "@/lib/eventFormat";
import { hasEnded } from "../../api/_lib/nights";
import type { EventWithVenue } from "@/types";

describe("nycToday", () => {
  it("is New York's date even late at night", () => {
    expect(nycToday(new Date("2026-12-21T03:00:00Z"))).toBe("2026-12-20");
  });
});

describe("tonight after midnight", () => {
  const at1am = new Date("2026-12-21T06:00:00Z"); // 1 AM in New York on Dec 21
  it("lasts until 3 AM", () => {
    expect(nycTonight(at1am)).toBe("2026-12-20");
    expect(nycTonight(new Date("2026-12-21T07:59:00Z"))).toBe("2026-12-20");
    expect(nycTonight(new Date("2026-12-21T08:00:00Z"))).toBe("2026-12-21");
  });
});

describe("hasEnded", () => {
  const show = (time_start: string | null, time_end: string | null = null, later_times: string[] = []) => ({
    date: "2026-12-20", time_start, time_end, later_times,
  });
  it("drops what is over by the afternoon", () => {
    const at4pm = new Date("2026-12-20T21:00:00Z");
    expect(hasEnded(show("00:00:00"), at4pm)).toBe(true);
    expect(hasEnded(show("10:00:00"), at4pm)).toBe(true);
    expect(hasEnded(show("10:00:00", null, ["15:00"]), at4pm)).toBe(false);
    expect(hasEnded(show("15:00:00"), at4pm)).toBe(false);
    expect(hasEnded(show("12:00:00", "17:00:00"), at4pm)).toBe(false);
    expect(hasEnded(show("23:00:00", "03:00:00"), at4pm)).toBe(false);
    expect(hasEnded(show(null), at4pm)).toBe(false);
    expect(hasEnded({ ...show("10:00:00"), date: "2026-12-21" }, at4pm)).toBe(false);
  });
  it("keeps what is still on after midnight", () => {
    const at1am = new Date("2026-12-21T06:00:00Z");
    expect(hasEnded(show("19:00:00"), at1am)).toBe(true);
    expect(hasEnded(show("19:00:00", null, ["23:00"]), at1am)).toBe(false);
    expect(hasEnded(show("22:00:00"), at1am)).toBe(false);
    expect(hasEnded(show("22:00:00", "00:30:00"), at1am)).toBe(true);
    expect(hasEnded(show("22:00:00", "03:00:00"), at1am)).toBe(false);
    expect(hasEnded(show(null), at1am)).toBe(false);
  });
});

const ev = (over: Partial<EventWithVenue>) => ({ id: Math.random().toString(), date: "2026-12-20", time_start: null, ...over }) as EventWithVenue;

describe("list helpers", () => {
  it("sorts by date, then time, with unknown times last", () => {
    const sorted = sortEvents([
      ev({ id: "c", time_start: null }),
      ev({ id: "b", time_start: "21:00:00" }),
      ev({ id: "a", time_start: "19:30:00" }),
      ev({ id: "d", date: "2026-12-19", time_start: "23:00:00" }),
    ]);
    expect(sorted.map((e) => e.id)).toEqual(["d", "a", "b", "c"]);
  });

  it("writes nights, counts and prices", () => {
    expect(countShows(1)).toBe("1 show");
    expect(countShows(12)).toBe("12 shows");
    expect(nightName("2026-12-20", "2026-12-20")).toBe("Tonight");
    expect(nightName("2026-12-21", "2026-12-20")).toBe("Tomorrow");
    expect(priceLabel({ price_type: "free", price_amount: null })).toBe("Free");
    expect(priceLabel({ price_type: "cover", price_amount: 15 })).toBe("$15");
    expect(priceLabel({ price_type: "ticketed", price_amount: null })).toBe("Check venue for price");
    expect(priceLabel({ price_type: null, price_amount: null })).toBe("Check venue for price");
    expect(priceLabel({ price_type: "ticketed", price_amount: 12.5 })).toBe("$12.50");
    expect(priceConfidence({ price_type: "free", price_amount: null, price_confidence: "high" })).toBe("high");
    // An old price nobody confirmed, and no price at all.
    expect(priceConfidence({ price_type: "free", price_amount: null, price_confidence: null })).toBe("low");
    expect(priceConfidence({ price_type: "ticketed", price_amount: null, price_confidence: "high" })).toBe("low");
    expect(timesLabel({ time_start: "19:00:00", later_times: ["21:30"] })).toBe("7 PM & 9:30 PM");
    expect(timesLabel({ time_start: null, later_times: null })).toBeNull();
  });
});
