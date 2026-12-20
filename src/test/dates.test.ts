import { describe, expect, it } from "vitest";
import { activePreset, nycToday, presetRange, weekendLabel, weekendRange } from "@/lib/dates";
import { headline, priceLabel, sortEvents } from "@/lib/eventFormat";
import type { EventWithVenue } from "@/types";

describe("nycToday", () => {
  it("is New York's date even late at night", () => {
    expect(nycToday(new Date("2026-12-21T03:00:00Z"))).toBe("2026-12-20");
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
  });
});
