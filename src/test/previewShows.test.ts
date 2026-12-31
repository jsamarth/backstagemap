import { describe, expect, it } from "vitest";
import { buildPreview, parsePreviewOptions } from "@api/_lib/previewShows";
import type { EventWithVenue } from "@/types";

const today = "2026-12-25", tomorrow = "2026-12-26";
const now = new Date("2026-12-25T18:00:00Z");
const show = (i: number, date = tomorrow, more: Partial<EventWithVenue> = {}) =>
  ({
    id: String(i), venue_id: "venue", date, event_name: `Band ${i}`, time_start: "20:00:00",
    event_type: "live_band", genres: ["jazz"], price_type: "paid", hidden_reason: null,
    venues: { id: "venue", name: "Test Cellar", address: "Test St", neighborhood: "east_village" },
    ...more,
  }) as EventWithVenue;
const build = (rows: EventWithVenue[], options = {}) => buildPreview(rows, today, today, null, options, now);

describe("guest preview policy", () => {
  it("leaves tonight open, limits every future night independently, and stops after six nights", () => {
    const rows = [...Array.from({ length: 5 }, (_, i) => show(i, today)),
      ...Array.from({ length: 7 }, (_, i) => show(i + 10)),
      ...Array.from({ length: 6 }, (_, i) => show(i + 20, "2026-12-31")),
      show(99, "2027-01-01")];
    const preview = build(rows);
    expect(preview.shows.filter((e) => e.date === today)).toHaveLength(5);
    expect(preview.shows.filter((e) => e.date === tomorrow)).toHaveLength(3);
    expect(preview.shows.filter((e) => e.date === "2026-12-31")).toHaveLength(3);
    expect(preview.counts).toEqual({ [today]: 5, [tomorrow]: 7, "2026-12-31": 6 });
    expect(build([...rows].reverse()).shows).toEqual(preview.shows);
  });

  it("samples after applying filters and reports the actual matching count", () => {
    const rows = [...Array.from({ length: 6 }, (_, i) => show(i)),
      ...Array.from({ length: 4 }, (_, i) => show(i + 10, tomorrow, { price_type: "free" }))];
    const options = parsePreviewOptions({ filters: { prices: ["free"], areas: ["East Village"] } });
    const preview = build(rows, options);
    expect(preview.shows).toHaveLength(3);
    expect(preview.shows.every((e) => e.price_type === "free")).toBe(true);
    expect(preview.counts[tomorrow]).toBe(4);
    expect(preview.areaCounts[tomorrow]).toEqual([["East Village", 4]]);
    expect(build(rows, parsePreviewOptions({ filters: { prices: ["free"], areas: ["Williamsburg"] } })).counts[tomorrow]).toBeUndefined();
  });

  it("chooses search matches before sampling, omits hidden events, and supports tonight-only control", () => {
    const rows = [show(1, today), ...Array.from({ length: 7 }, (_, i) => show(i + 10)),
      show(99, tomorrow, { event_name: "Special Live Session" }),
      show(100, tomorrow, { event_name: "Special Live Session", hidden_reason: "test" })];
    expect(build(rows, { search: "special live session" }).shows.map((e) => e.id)).toEqual(["99"]);
    expect(build(rows, { variant: "control" }).shows).toEqual([rows[0]]);
  });
});
