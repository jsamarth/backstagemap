import { describe, expect, it } from "vitest";
import { byEvent, repeatsInWords } from "@api/_lib/eventDates";

describe("repeatsInWords", () => {
  it("says how a show repeats, and how far it is listed", () => {
    expect(repeatsInWords(["2027-01-05", "2026-12-29", "2027-01-12"])).toBe("Every Tuesday, listed until January 12");
    expect(repeatsInWords(["2026-12-30", "2026-12-31", "2027-01-01"])).toBe("Every night, listed until January 1");
  });

  it("doesn't say every when a date is missing, or for two dates", () => {
    expect(repeatsInWords(["2026-12-29", "2027-01-05", "2027-01-19"])).toBe("3 dates, listed until January 19");
    expect(repeatsInWords(["2026-12-29", "2027-01-05"])).toBe("2 dates, listed until January 5");
    expect(repeatsInWords(["2026-12-29", "2026-12-29"])).toBe("");
  });
});

it("lists an event once, where its first date is", () => {
  const show = (id: string, recurring_id: string | null) => ({ id, recurring_id });
  const events = byEvent([show("1", null), show("2", "r"), show("3", null), show("4", "r")]);
  expect(events.map((dates) => dates.map((e) => e.id))).toEqual([["1"], ["2", "4"], ["3"]]);
});
