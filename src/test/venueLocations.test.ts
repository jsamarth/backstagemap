import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { EXCLUDED_VENUES, UNCONFIRMED_VENUES, VENUE_LOCATIONS } from "../../api/_lib/venueLocations";
import { relocateVenues } from "../../api/_lib/venueRelocation";
import { getNeighborhoodFromCoords } from "@/trigger/lib/geo";

const [first, second] = VENUE_LOCATIONS;
const [gone, busy] = UNCONFIRMED_VENUES;
const [excluded] = EXCLUDED_VENUES;

function fakeSupabase() {
  const update = vi.fn();
  const remove = vi.fn();
  const venues = [
    { ...first, name: "Old address", address: "Google's address" },
    { ...second, name: "Already done" },
    { ...first, id: gone.id, name: gone.name },
    { ...first, id: busy.id, name: busy.name },
    { ...first, id: excluded.id, name: excluded.name },
    { ...first, id: "new", name: "Added later" },
  ];
  const events = [
    { venue_id: gone.id, date: "2020-01-01" },
    { venue_id: busy.id, date: "2999-01-01" },
    { venue_id: excluded.id, date: "2999-01-01" },
  ];
  const client = {
    from: (table: string) => ({
      select: () => ({
        limit: async () => ({ data: venues, error: null }),
        in: async () => ({ data: table === "events" ? events : [], error: null }),
      }),
      update: (values: unknown) => ({ eq: async (_: string, id: string) => (update(id, values), { error: null }) }),
      delete: () => ({ eq: async (_: string, id: string) => (remove(id), { error: null }) }),
    }),
  };
  return { client: client as unknown as SupabaseClient, update, remove };
}

describe("venue locations", () => {
  it("lists each venue once, with a source, inside the area the map covers", () => {
    const ids = [...VENUE_LOCATIONS, ...UNCONFIRMED_VENUES, ...EXCLUDED_VENUES].map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const v of VENUE_LOCATIONS) {
      expect(v.source).toMatch(/^(overture:.+|nyc-open-data)$/);
      expect(v.address).toMatch(/, (NY|NJ) \d{5}$/);
      expect(v.latitude).toBeGreaterThan(40.4);
      expect(v.latitude).toBeLessThan(41);
      expect(v.longitude).toBeGreaterThan(-74.3);
      expect(v.longitude).toBeLessThan(-73.6);
      expect(v.neighborhood).toBe(getNeighborhoodFromCoords(v.latitude, v.longitude));
    }
  });

  it("saves nothing without apply", async () => {
    const { client, update, remove } = fakeSupabase();
    const report = await relocateVenues(client, { apply: false });
    expect(report).toMatchObject({ toUpdate: 1, updated: 0, toRemove: [gone.name, excluded.name], removed: 0, notCovered: ["Added later"] });
    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("updates changed venues and removes excluded ones with their shows, but keeps an unconfirmed one that has upcoming shows", async () => {
    const { client, update, remove } = fakeSupabase();
    const report = await relocateVenues(client, { apply: true });
    expect(report).toMatchObject({ updated: 1, removed: 2, showsRemoved: 2, keptForUpcomingShows: [busy.name], errors: [] });
    expect(update.mock.calls.map(([id]) => id)).toEqual([first.id]);
    expect(remove.mock.calls).toEqual([[gone.id], [excluded.id]]);
  });
});
