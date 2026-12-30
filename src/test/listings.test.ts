import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { comingShows, fetchOfVenues } from "../../api/_lib/listings";
import { listingsClient } from "../../api/_lib/supabase";

const MINUTE = 60_000;

/** A database that answers with one show, or fails while `down`. */
function database() {
  const state = { down: false, asked: 0 };
  const read: Record<string, unknown> = {
    returns: async () => {
      state.asked++;
      return state.down ? { data: null, error: { code: "PGRST002", message: "down" } } : { data: [{ id: `show ${state.asked}` }], error: null };
    },
  };
  for (const m of ["select", "gte", "lt", "is", "order", "range"]) read[m] = () => read;
  return { state, db: { from: () => read } as unknown as SupabaseClient };
}

describe("the list that pages share", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("asks once, and keeps the older list while the database is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { state, db } = database();
    const ids = async () => (await comingShows(db, "2026-12-30")).map((s) => s.id);
    expect(await Promise.all([ids(), ids()])).toEqual([["show 1"], ["show 1"]]);

    state.down = true;
    vi.advanceTimersByTime(16 * MINUTE);
    expect([await ids(), await ids(), state.asked]).toEqual([["show 1"], ["show 1"], 2]);
    vi.advanceTimersByTime(2 * MINUTE);
    expect([await ids(), state.asked]).toEqual([["show 1"], 3]);

    state.down = false;
    vi.advanceTimersByTime(2 * MINUTE);
    expect(await ids()).toEqual(["show 4"]);
  });

  it("doesn't pass one night's list off as the next, or remember a first failure", async () => {
    const { state, db } = database();
    await comingShows(db, "2026-12-31");
    state.down = true;
    await expect(comingShows(db, "2027-01-01")).rejects.toMatchObject({ code: "PGRST002" });
    state.down = false;
    expect(await comingShows(db, "2027-01-01")).toHaveLength(1);
  });
});

describe("reading the shows of some venues", () => {
  it("asks for a hundred venues at a time, and not at all for none", async () => {
    const asked: number[] = [];
    const build = async (ids: string[]) => (asked.push(ids.length), { data: ids, error: null });
    const venues = Array.from({ length: 150 }, (_, i) => `v${i}`);
    expect(await fetchOfVenues(venues, build)).toEqual(venues);
    expect(await fetchOfVenues([], build)).toEqual([]);
    expect(asked).toEqual([100, 50]);
  });
});

describe("a database that doesn't answer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("is given up on", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://db.example");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "key");
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    vi.stubGlobal("fetch", (_: unknown, init: RequestInit) => new Promise((_done, fail) => init.signal!.addEventListener("abort", () => fail(new Error("gave up")))));
    const answer = listingsClient().from("shows").select("id").then((r) => r);
    await vi.waitFor(() => expect(timeout).toHaveBeenCalledWith(8_000));
    limit.abort();
    expect((await answer).error?.message).toContain("gave up");
  });
});
