// The venues with shows coming up, for /venues and search. A new venue joins by itself with its first show.

import type { SupabaseClient } from "@supabase/supabase-js";
import { isListed } from "./listingFacts.js";
import { fetchAll } from "./listings.js";
import { hasEnded, type ShowTimes } from "./nights.js";
import { boroughOf, neighborhoodLabel } from "./topics.js";

export interface ListedVenue {
  id: string;
  name: string;
  address: string;
  neighborhood: string | null;
  /** The date of its next show. */
  next: string;
}

type VenueInfo = Omit<ListedVenue, "next">;
type Show = ShowTimes & { event_name: string; hidden_reason: string | null; venues: VenueInfo | null };

export const VENUE_LIST_FIELDS =
  "event_name, date, time_start, time_end, later_times, hidden_reason, venues(id, name, address, neighborhood)";

/** Lowercase, without accents or curly quotes, so "barbes" finds "Barbès". */
export const plain = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[‘’]/g, "'").toLowerCase().replace(/\s+/g, " ").trim();

/** People look for "The Bell House" under B. */
export const sortName = (name: string) => plain(name).replace(/^the /, "");

/** Every venue with a show that isn't over, by name. */
export function venuesOf(shows: Show[], now: Date = new Date()): ListedVenue[] {
  const venues = new Map<string, ListedVenue>();
  for (const e of shows) {
    if (!e.venues || !isListed(e) || hasEnded(e, now)) continue;
    const known = venues.get(e.venues.id);
    if (known && known.next <= e.date) continue;
    const { id, name, address, neighborhood } = e.venues;
    venues.set(id, { id, name, address, neighborhood, next: e.date });
  }
  return [...venues.values()].sort((a, b) => sortName(a.name).localeCompare(sortName(b.name)));
}

export async function comingVenues(supabase: SupabaseClient, tonight: string, now: Date): Promise<ListedVenue[]> {
  const shows = await fetchAll<Show>((from, to) =>
    supabase
      .from("shows")
      .select(VENUE_LIST_FIELDS)
      .gte("date", tonight)
      .is("hidden_reason", null)
      .order("date")
      .order("id")
      .range(from, to)
      .returns<Show[]>(),
  );
  return venuesOf(shows, now);
}

export interface VenueArea {
  name: string;
  venues: ListedVenue[];
}

const BOROUGHS = ["Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"];

/** Venues by borough, then neighborhood by name. */
export function venuesByArea(venues: ListedVenue[]): { borough: string; count: number; areas: VenueArea[] }[] {
  // Only Manhattan addresses say "New York, NY".
  const boroughs = venues.map((v) => boroughOf(v) ?? (/, New York, NY\b/i.test(v.address) ? "Manhattan" : "Elsewhere"));
  return [...BOROUGHS, "Elsewhere"].flatMap((borough) => {
    const here = venues.filter((_, i) => boroughs[i] === borough);
    if (!here.length) return [];
    const areas = new Map<string, ListedVenue[]>();
    for (const v of here) {
      const name = v.neighborhood ? neighborhoodLabel(v.neighborhood) : "Other areas";
      areas.set(name, [...(areas.get(name) ?? []), v]);
    }
    const last = (name: string) => Number(name === "Other areas");
    return [
      {
        borough,
        count: here.length,
        areas: [...areas]
          .map(([name, list]) => ({ name, venues: list }))
          .sort((a, b) => last(a.name) - last(b.name) || a.name.localeCompare(b.name)),
      },
    ];
  });
}

/** Venues whose name has every word that was typed. */
export function findVenues<V extends { name: string }>(venues: V[], query: string): V[] {
  const words = plain(query).split(" ").filter(Boolean);
  return words.length ? venues.filter((v) => words.every((w) => plain(v.name).includes(w))) : [];
}

export const VENUES_TITLE = "Live music venues in NYC with shows coming up";
