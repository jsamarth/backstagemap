import type { SupabaseClient } from "@supabase/supabase-js";
import { nycToday } from "./scrapeRules.js";
import { EXCLUDED_VENUES, UNCONFIRMED_VENUES, VENUE_LOCATIONS, type VenueLocation } from "./venueLocations.js";

type StoredVenue = Pick<VenueLocation, "id" | "address" | "latitude" | "longitude" | "neighborhood">;

export function needsUpdate(stored: StoredVenue, next: VenueLocation): boolean {
  return (
    stored.address !== next.address ||
    stored.latitude !== next.latitude ||
    stored.longitude !== next.longitude ||
    stored.neighborhood !== next.neighborhood
  );
}

/**
 * Overwrites the addresses, coordinates and neighborhoods that came from Google Places with the ones in
 * venueLocations.ts. Removes venues no permitted source could confirm, unless they have upcoming shows, and
 * the excluded venues together with their shows. Saves nothing unless `apply` is set.
 */
export async function relocateVenues(supabase: SupabaseClient, { apply }: { apply: boolean }) {
  const { data, error } = await supabase.from("venues").select("id, name, address, latitude, longitude, neighborhood").limit(1000);
  if (error) throw new Error(error.message);
  const stored = new Map((data ?? []).map((v) => [v.id as string, v as StoredVenue & { name: string }]));

  const updates = VENUE_LOCATIONS.filter((next) => {
    const venue = stored.get(next.id);
    return venue && needsUpdate(venue, next);
  });

  const candidates = UNCONFIRMED_VENUES.filter((v) => stored.has(v.id));
  const { data: shows, error: showsError } = await supabase
    .from("events")
    .select("venue_id, date")
    .in("venue_id", [...UNCONFIRMED_VENUES, ...EXCLUDED_VENUES].map((v) => v.id));
  if (showsError) throw new Error(showsError.message);
  const today = nycToday();
  const withUpcoming = new Set((shows ?? []).filter((s) => s.date >= today).map((s) => s.venue_id));
  const removals = [
    ...candidates.filter((v) => !withUpcoming.has(v.id)),
    ...EXCLUDED_VENUES.filter((v) => stored.has(v.id)),
  ];

  const known = new Set([...VENUE_LOCATIONS, ...UNCONFIRMED_VENUES, ...EXCLUDED_VENUES].map((v) => v.id));
  const errors: string[] = [];
  let updated = 0;
  let removed = 0;

  if (apply) {
    for (let i = 0; i < updates.length; i += 10) {
      await Promise.all(
        updates.slice(i, i + 10).map(async ({ id, address, latitude, longitude, neighborhood }) => {
          const { error } = await supabase.from("venues").update({ address, latitude, longitude, neighborhood }).eq("id", id);
          if (error) errors.push(`${id}: ${error.message}`);
          else updated++;
        }),
      );
    }
    for (const { id, name } of removals) {
      const { error } = await supabase.from("venues").delete().eq("id", id);
      if (error) errors.push(`${name}: ${error.message}`);
      else removed++;
    }
  }

  return {
    applied: apply,
    toUpdate: updates.length,
    updated,
    toRemove: removals.map((v) => v.name),
    removed,
    keptForUpcomingShows: candidates.filter((v) => withUpcoming.has(v.id)).map((v) => v.name),
    showsRemoved: (shows ?? []).filter((s) => removals.some((v) => v.id === s.venue_id)).length,
    // Added after the list was made, so still holding Google's data.
    notCovered: [...stored.values()].filter((v) => !known.has(v.id)).map((v) => v.name),
    errors,
  };
}
