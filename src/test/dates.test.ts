import { describe, expect, it } from "vitest";
import { activePreset, nycToday, nycTonight, presetRange, weekendLabel, weekendRange } from "@/lib/dates";
import { hasEnded, headline, priceLabel, sortEvents, timesLabel } from "@/lib/eventFormat";
import type { EventWithVenue } from "@/types";

describe("nycToday", () => {
  it("is New York's date even late at night", () => {
    expect(nycToday(new Date("2026-12-21T03:00:00Z"))).toBe("2026-12-20");
  });
});

describe("tonight after midnight", () => {
  const at1am = new Date("2026-12-21T06:00:00Z"); // 1 AM in New York on Dec 21
  it("lasts until 4 AM", () => {
    expect(nycTonight(at1am)).toBe("2026-12-20");
    expect(nycTonight(new Date("2026-12-21T09:00:00Z"))).toBe("2026-12-21");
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

describe("weekendRange", () => {
  it("looks ahead to Friday from midweek", () => {
    expect(weekendRange("2026-12-16")).toEqual({ start: "2026-12-18", end: "2026-12-20" }); // Wednesday
  });
  it("starts today from Friday or Saturday", () => {
    expect(weekendRange("2026-12-18")).toEqual({ start: "2026-12-18", end: "2026-12-20" }); // Friday
    expect(weekendRange("2026-12-19")).toEqual({ start: "2026-12-19", end: "2026-12-20" }); // Saturday
  });
  it("means next weekend on a Sunday", () => {
    expect(weekendRange("2026-12-20")).toEqual({ start: "2026-12-25", end: "2026-12-27" });
    expect(weekendLabel("2026-12-20")).toBe("Next weekend");
    expect(weekendLabel("2026-12-16")).toBe("This weekend");
  });
});

describe("presets", () => {
  const today = "2026-12-16";
  it("round-trips each preset", () => {
    for (const p of ["tonight", "tomorrow", "weekend", "any"] as const) {
      const r = presetRange(p, today);
      expect(activePreset(r.date, r.dateEnd, today)).toBe(p);
    }
  });
  it("returns null for a custom date", () => {
    expect(activePreset("2027-01-09", null, today)).toBeNull();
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

  it("writes headlines and prices", () => {
    expect(headline(1, "tonight", "2026-12-20")).toBe("1 show tonight");
    expect(headline(12, "any", null)).toBe("12 upcoming shows");
    expect(headline(4, "weekend", "2026-12-25", "Next weekend")).toBe("4 shows next weekend");
    expect(headline(3, null, "2027-01-09")).toBe("3 shows on Sat, Jan 9");
    expect(priceLabel({ price_type: "free", price_amount: null })).toBe("Free");
    expect(priceLabel({ price_type: "cover", price_amount: 15 })).toBe("$15");
    expect(priceLabel({ price_type: "ticketed", price_amount: null })).toBe("Tickets");
    expect(priceLabel({ price_type: null, price_amount: null })).toBe("Price not listed");
    expect(timesLabel({ time_start: "19:00:00", later_times: ["21:30"] })).toBe("7 PM & 9:30 PM");
    expect(timesLabel({ time_start: null, later_times: null })).toBeNull();
  });
});
