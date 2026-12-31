import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { findRepeats, hideRepeats, type RepeatRow } from "../../api/_lib/repeats";

const ELSEWHERE = "aa376d70-3d11-4664-88c6-21b9c8217f6b";
const ZONE_ONE = "7e9a283a-cea7-4505-912b-9044fb5bb2c6";

const row = (id: string, event_name: string, time_start: string | null = "20:00:00", more: Partial<RepeatRow> = {}): RepeatRow => ({
  id, venue_id: "v", event_name, date: "2027-01-05", time_start, hidden_reason: null, ...more,
});
const hidden = (...rows: RepeatRow[]) => [...findRepeats(rows).keys()];

describe("shows listed twice", () => {
  it("keeps a show on one pin when two venues share a calendar", () => {
    const at = (id: string, venue_id: string) => row(id, "Sam Burton", "19:00:00", { venue_id });
    expect([...findRepeats([at("1", ZONE_ONE), at("2", ELSEWHERE)])]).toEqual([["1", "Repeat: also listed at Elsewhere"]]);
    expect(hidden(at("1", ZONE_ONE))).toEqual([]);
    // Two bars can both have "Live Jazz".
    expect(hidden(at("1", "bar"), at("2", "club"))).toEqual([]);
  });

  it("keeps the fuller listing of one show", () => {
    expect(hidden(row("1", "Jams", "23:00:00"), row("2", "Herbert Holler's Jams", "23:00:00"))).toEqual(["1"]);
    expect(hidden(row("1", "The Realm of Possibility (Residency Pass)"), row("2", "The Realm of Possibility"))).toEqual(["1"]);
    expect(hidden(row("1", "The Flaming Lips - 2 Day Ticket", null), row("2", "The Flaming Lips", "19:00:00"))).toEqual(["1"]);
    expect(hidden(row("1", "SHAKE!", "22:00:00"), row("2", "shake! with monk one + Prestige", null))).toEqual(["2"]);
    expect(hidden(row("1", "Brass Against"), row("2", "BRASS AGAINST With Special Guest Morgan James", "19:00:00"))).toEqual(["1"]);
  });

  it("hides what was saved for a place without shows", () => {
    expect(hidden(row("1", "Karaoke", null, { venue_id: "e66cae3b-072b-4fdb-96d6-97d688db5600" }))).toEqual(["1"]);
  });

  it("sees one weekly night under two opening times", () => {
    expect(hidden(row("1", "Showtime Fridays", "23:00:00"), row("2", "Showtime Fridays @ CODE", "21:00:00"))).toEqual(["1"]);
    expect(hidden(row("1", "Jazz Trio", "19:00:00"), row("2", "Jazz Trio Late", "22:00:00"))).toEqual([]);
  });

  it("knows both names of Idaho's jam", () => {
    const idaho = { venue_id: "b9926b6e-e91a-42ba-b04c-82e4f7788718" };
    expect(hidden(row("1", "Open Old-Time Jam Session", "19:00:00", idaho), row("2", "Old-Thyme Jam", "19:00:00", idaho))).toEqual(["1"]);
  });

  it("hides Music Hall of Williamsburg's shows until its shared calendar is read again", () => {
    const at = { venue_id: "648cd017-595d-409e-848d-d9625a9c9d68" };
    expect(hidden(row("1", "Dark Star Orchestra", null, { ...at, parsed_at: "2026-12-28T21:55:57+00:00" }))).toEqual(["1"]);
    expect(hidden(row("1", "Kitchen Dwellers", null, { ...at, parsed_at: "2026-12-29T18:00:00+00:00" }))).toEqual([]);
  });

  it("leaves different shows alone", () => {
    for (const [a, b] of [
      [row("1", "Investigation", "22:00:00"), row("2", "Investigation and Friends", "23:15:00")],
      [row("1", "Afternoon Jam Session", "14:00:00"), row("2", "Late Night Jam Session", "23:55:00")],
      [row("1", "Johnny O'Neal Trio", "22:30:00"), row("2", "Johnny O'Neal Sextet", "22:30:00")],
      [row("1", "Jazz", "19:00:00"), row("2", "Jazz with Ana", "20:00:00")],
      [row("1", "Quiet Night"), row("2", "Quiet Night", "20:00:00", { date: "2027-01-06" })],
    ])
      expect(hidden(a, b)).toEqual([]);
  });

  it("doesn't hide the copy of a show that is hidden itself", () => {
    expect(hidden(row("1", "Jams"), row("2", "Holler's Jams", "20:00:00", { hidden_reason: "Vetting: comedy" }))).toEqual([]);
  });

  it("shows a row again once its twin is gone, and touches no other reason", async () => {
    const rows = [
      row("1", "Jams", "20:00:00", { hidden_reason: 'Repeat: same show as "Holler\'s Jams"' }),
      row("2", "Trivia", "20:00:00", { hidden_reason: "Vetting: trivia or games" }),
    ];
    const updates: unknown[] = [];
    const read: Record<string, unknown> = { range: async () => ({ data: rows, error: null }) };
    for (const m of ["gte", "order"]) read[m] = () => read;
    const db = {
      from: () => ({ select: () => read, update: (v: object) => ({ eq: async (_: string, id: string) => (updates.push({ ...v, id }), { error: null }) }) }),
    } as unknown as SupabaseClient;
    await hideRepeats(db, "2027-01-01");
    expect(updates).toEqual([{ hidden_reason: null, id: "1" }]);
  });
});
