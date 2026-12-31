import { describe, expect, it } from "vitest";
import { costOf, sortShows, type SortKey } from "@/lib/sorting";
import type { EventWithVenue } from "@/types";

const show = (id: string, over: Record<string, unknown> = {}, latitude = 40.7) =>
  ({ id, event_name: id, date: "2026-12-30", time_start: "20:00", price_type: null, price_amount: null, minimum_spend_required: false, minimum_spend_amount: null, ...over, venues: { latitude, longitude: -73.95 } }) as unknown as EventWithVenue;
const ids = (shows: EventWithVenue[], sort: SortKey, position = { latitude: 40.7, longitude: -73.95 }) => sortShows(shows, sort, position).map((e) => e.id);

describe("sorting shows", () => {
  it("puts free shows first, then the cheapest, and unknown prices last", () => {
    expect(ids([
      show("unknown"),
      show("cover without an amount", { price_type: "cover", time_start: "21:00" }),
      show("twenty", { price_type: "ticketed", price_amount: 20 }),
      show("must buy something", { price_type: "free", minimum_spend_required: true, time_start: "18:00" }),
      show("free, late", { price_type: "free", time_start: "23:00" }),
      show("free, early", { price_type: "free", time_start: "19:00" }),
      show("ten", { price_type: "cover", price_amount: 10 }),
    ], "price")).toEqual(["free, early", "free, late", "must buy something", "ten", "twenty", "unknown", "cover without an amount"]);
  });

  it("counts a minimum spend as part of the price", () => {
    const cost = (over: Record<string, unknown>) => costOf(show("x", over));
    expect(cost({ price_type: "free", minimum_spend_amount: 25 })).toBe(25);
    expect(cost({ price_type: "cover", price_amount: 10, minimum_spend_amount: 25 })).toBe(35);
    expect(cost({ minimum_spend_amount: 25 })).toBe(25);
    expect(cost({ price_type: "cover" })).toBeNull();
  });

  it("puts the closest first, and a venue without a place last", () => {
    expect(ids([show("nowhere", {}, NaN), show("far", {}, 40.8), show("near", {}, 40.71), show("near, earlier", { time_start: "18:00" }, 40.71)], "distance"))
      .toEqual(["near, earlier", "near", "far", "nowhere"]);
  });

  it("sorts names without The, accents or case, and leaves the list it was given alone", () => {
    const given = [show("The Zebras"), show("Émile"), show("dj night"), show("Fats")];
    expect(ids(given, "name")).toEqual(["dj night", "Émile", "Fats", "The Zebras"]);
    expect(given[0].id).toBe("The Zebras");
  });

  it("sorts by time across midnight, with unknown times last", () => {
    expect(ids([show("unknown", { time_start: null }), show("1 AM", { time_start: "01:00" }), show("11 PM", { time_start: "23:00" })], "time")).toEqual(["11 PM", "1 AM", "unknown"]);
  });
});
