import type { PostgrestError } from "@supabase/supabase-js";
import { eventTypeFrom, genresIn } from "@api/_lib/listingFacts";
import { fallbackGenres } from "@api/_lib/musicVenues";
import { EVENT_COLUMNS, EVENT_COLUMNS_BEFORE_SHOW_FACTS, VENUE_COLUMNS, type EventWithVenue } from "@/types";

// Until the show_facts and price_confidence migrations have run, asking for its columns fails. Then the site asks
// without them.
let hasShowFacts = true;
const MISSING_OR_NOT_GRANTED = ["42703", "42501"];

/**
 * Shows saved before genres existed get them from names, the way the scraper would. Their type was
 * often a guess, so karaoke or a band could be called an open mic: the name has to back it up.
 */
export function withGenres(e: EventWithVenue): EventWithVenue {
  if (e.genres) return e;
  const named = genresIn(e.event_name, e.artist_name);
  return {
    ...e,
    event_type: eventTypeFrom(e.event_type, e.event_name),
    genres: named.length ? named : fallbackGenres(e.venues.name),
  };
}

/** Runs a query for shows with their venue, given the columns to ask for. */
export async function readShows(run: (columns: string) => Promise<EventWithVenue[]>): Promise<EventWithVenue[]> {
  if (hasShowFacts) {
    try {
      return (await run(`${EVENT_COLUMNS}, venues(${VENUE_COLUMNS})`)).map(withGenres);
    } catch (err) {
      if (!MISSING_OR_NOT_GRANTED.includes((err as PostgrestError).code)) throw err;
      hasShowFacts = false;
    }
  }
  const rows = await run(`${EVENT_COLUMNS_BEFORE_SHOW_FACTS}, venues(${VENUE_COLUMNS})`);
  return rows.map((e) => withGenres({ ...e, later_times: null, price_confidence: null }));
}
