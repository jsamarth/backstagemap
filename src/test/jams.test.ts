import { describe, expect, it } from "vitest";
import { CHECK_AGAIN_DAYS, JAMS, JAM_VENUES, type Jam, jamDates, jamNames, planJams } from "../../api/_lib/jams";
import { addDays } from "../../api/_lib/scrapeRules";
import { VENUE_LOCATIONS } from "../../api/_lib/venueLocations";

const today = "2026-12-27"; // a Sunday
const now = new Date("2026-12-27T15:00:00Z");
const base: Jam = {
  venueId: "v", name: "Test Jam", start: "20:00", end: null, genres: ["jazz"], source: "https://example.com", checked: "2026-12-26",
};
type Show = Parameters<typeof planJams>[0][number];

/** What the database holds after a plan is saved. */
const asSaved = (rows: ReturnType<typeof planJams>["save"], parsedAt = now): Show[] =>
  rows.map((r, i) => ({
    ...r,
    id: `ours-${i}`,
    time_start: r.time_start && `${r.time_start}:00`,
    time_end: r.time_end && `${r.time_end}:00`,
    parsed_at: parsedAt.toISOString(),
  }));

describe("jam dates", () => {
  it("lists a weekly jam, except on holidays", () => {
    expect(jamDates({ ...base, on: { days: [4, 5] } }, today).slice(0, 3)).toEqual(["2027-01-07", "2027-01-08", "2027-01-14"]);
    expect(jamDates({ ...base, on: { days: [4] } }, "2026-11-20")).not.toContain("2026-11-26");
  });

  it("works out the 1st and 3rd Wednesdays, until the season ends", () => {
    const jam: Jam = { ...base, on: { days: [3], weeks: [1, 3] }, until: "2027-02-02" };
    expect(jamDates(jam, today)).toEqual(["2027-01-06", "2027-01-20"]);
  });

  it("keeps exact dates, even on a holiday, and drops past ones", () => {
    expect(jamDates({ ...base, dates: ["2026-12-26", "2027-01-01", "2027-12-01"] }, today)).toEqual(["2027-01-01"]);
  });

  it("stops listing a jam nobody has checked again", () => {
    const jam: Jam = { ...base, on: { days: [1] } };
    expect(jamDates(jam, addDays(jam.checked, CHECK_AGAIN_DAYS))).not.toEqual([]);
    expect(jamDates(jam, addDays(jam.checked, CHECK_AGAIN_DAYS + 1))).toEqual([]);
  });
});

describe("the jam list", () => {
  it("only names venues we have a location for", () => {
    const located = new Set(VENUE_LOCATIONS.map((v) => v.id));
    for (const { id } of JAM_VENUES) expect(located.has(id)).toBe(true);
    for (const jam of JAMS) expect(located.has(jam.venueId)).toBe(true);
  });

  it("has names that count as jams, are used once per venue and are safe in a query", () => {
    for (const jam of JAMS) {
      expect(jam.name).toMatch(/\bjam\b|\bseisi[uú]n/i);
      expect(jam.name).not.toMatch(/["\\]/);
      expect(jam.source).toMatch(/^https?:\/\//);
      expect(jam.on || jam.dates).toBeTruthy();
      expect(jamNames(jam.venueId).filter((n) => n === jam.name)).toHaveLength(1);
    }
  });
});

describe("saving jams", () => {
  const first = planJams([], now, today);

  it("adds Funkadelic's Saturdays with their price", () => {
    const rows = first.save.filter((r) => r.event_name === "Funkadelic Open Jam");
    expect(rows.map((r) => r.date).slice(0, 2)).toEqual(["2027-01-02", "2027-01-09"]);
    expect(rows[0]).toMatchObject({ time_start: "18:00", price_type: "cover", price_amount: 20 });
  });

  it("changes nothing on the next run, and saves again a day later", () => {
    expect(planJams(asSaved(first.save), now, today)).toEqual({ save: [], remove: [] });
    const dayOld = asSaved(first.save, new Date(now.getTime() - 90_000_000));
    expect(planJams(dayOld, now, today).save).toHaveLength(first.save.length);
  });

  it("steps aside when the venue lists the same jam, and leaves the venue's listing alone", () => {
    const ours = asSaved(first.save);
    const mine = ours.find((s) => s.event_name === "Tuesday Jazz Jam")!;
    const theirs: Show = { ...mine, id: "theirs", event_name: "Jam Session. House Band Set" };
    expect(planJams([...ours, theirs], now, today)).toEqual({ save: [], remove: [mine.id] });
    // A jam at another time of day is another jam.
    expect(planJams([...ours, { ...theirs, time_start: "14:00:00" }], now, today).remove).toEqual([]);
  });

  it("removes our own rows that are no longer on the list, and nobody else's", () => {
    const [row] = asSaved(first.save.filter((r) => r.event_name === "Funkadelic Open Jam"));
    const wrongDay = { ...row, id: "old", date: "2027-01-03" };
    const other = { ...row, id: "other", date: "2027-01-03", event_name: "Some Band" };
    expect(planJams([wrongDay, other], now, today).remove).toEqual(["old"]);
  });
});
