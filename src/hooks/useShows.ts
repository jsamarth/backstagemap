import { useQuery } from "@tanstack/react-query";
import type { PostgrestError } from "@supabase/supabase-js";
import { eventTypeFrom, genresIn, isNotAShow, isPlainKaraoke, isWrongNight } from "@api/_lib/listingFacts";
import { fallbackGenres } from "@api/_lib/musicVenues";
import { supabase } from "@/integrations/supabase/client";
import { nycTonight } from "@/lib/dates";
import { hasEnded } from "@api/_lib/nights";
import { fetchAllPages } from "@/lib/fetchAllPages";
import { EVENT_COLUMNS, EVENT_COLUMNS_BEFORE_SHOW_FACTS, VENUE_COLUMNS, type EventWithVenue } from "@/types";

const FIVE_MINUTES = 5 * 60 * 1000;

// Until the show_facts and price_confidence migrations have run, asking for its columns fails. Then the site asks
// without them.
let hasShowFacts = true;
const MISSING_OR_NOT_GRANTED = ["42703", "42501"];

/**
 * Shows saved before genres existed get them from names, the way the scraper would. Their type was
 * often a guess, so karaoke or a band could be called an open mic: the name has to back it up.
 */
function withGenres(e: EventWithVenue): EventWithVenue {
  if (e.genres) return e;
  const named = genresIn(e.event_name, e.artist_name);
  return {
    ...e,
    event_type: eventTypeFrom(e.event_type, e.event_name),
    genres: named.length ? named : fallbackGenres(e.venues.name),
  };
}

async function read(run: (columns: string) => Promise<EventWithVenue[]>): Promise<EventWithVenue[]> {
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

// The real site reads lists of shows through api/shows.ts, which visitors share. `bun run dev` doesn't
// run api/, and previews with made-up shows have no database behind it, so those ask directly.
const HAS_SHARED_SHOWS = import.meta.env.PROD && !import.meta.env.VITE_SAMPLE_DATA;

async function readShared(from: string, to: string | null): Promise<EventWithVenue[]> {
  const res = await fetch(`/api/shows?from=${from}${to ? `&to=${to}` : ""}`);
  if (!res.ok) throw new Error(`Shows didn't load: ${res.status}`);
  return ((await res.json()) as EventWithVenue[]).map(withGenres);
}

/** Leaves out what isn't live music, and what is already over. */
const isOn = (e: EventWithVenue) =>
  !e.hidden_reason && !isPlainKaraoke(e.event_name) && !isNotAShow(e.event_name) && !isWrongNight(e.event_name, e.date) && !hasEnded(e);

/** Shows from one date to another, or every show from a date on when `to` is null. */
export function useShows(from: string, to: string | null, enabled = true) {
  const result = useQuery({
    queryKey: ["shows", from, to],
    enabled,
    staleTime: FIVE_MINUTES,
    queryFn: async () => {
      if (HAS_SHARED_SHOWS) return (await readShared(from, to)).filter(isOn);
      const rows = await read((columns) =>
        fetchAllPages((first, last) => {
          let query = supabase
            .from("events")
            .select(columns)
            .gte("date", from)
            .order("date", { ascending: true })
            .order("time_start", { ascending: true, nullsFirst: false })
            .order("id");
          if (to) query = query.lte("date", to);
          return query.range(first, last).returns<EventWithVenue[]>();
        }),
      );
      return rows.filter(isOn);
    },
  });
  return {
    shows: result.data ?? [],
    isLoading: result.isLoading && !result.isPaused,
    // The database failed, or the visitor is offline. Not the same as no shows.
    loadFailed: result.isLoadingError || (result.isPending && result.isPaused),
    retry: () => void result.refetch(),
  };
}

export type ShowsResult = ReturnType<typeof useShows>;

/** One show, or null when it is gone or hidden. */
export function useShow(id: string) {
  return useQuery({
    queryKey: ["show", id],
    staleTime: FIVE_MINUTES,
    queryFn: async () => {
      const rows = await read(async (columns) => {
        const { data, error } = await supabase.from("events").select(columns).eq("id", id).returns<EventWithVenue[]>();
        // 22P02: the link holds something that isn't an id.
        if (error?.code === "22P02") return [];
        if (error) throw error;
        return data ?? [];
      });
      return rows.find((e) => !e.hidden_reason) ?? null;
    },
  });
}

/** A venue and its coming shows, or null when there is no such venue. */
export function useVenue(id: string, enabled = true) {
  return useQuery({
    queryKey: ["venue", id],
    enabled,
    staleTime: FIVE_MINUTES,
    queryFn: async () => {
      const { data: venue, error } = await supabase.from("venues").select(VENUE_COLUMNS).eq("id", id).maybeSingle();
      if (error?.code === "22P02") return null;
      if (error) throw error;
      if (!venue) return null;
      const shows = await read(async (columns) => {
        const { data, error } = await supabase
          .from("events")
          .select(columns)
          .eq("venue_id", id)
          .gte("date", nycTonight())
          .order("date", { ascending: true })
          .order("time_start", { ascending: true, nullsFirst: false })
          .returns<EventWithVenue[]>();
        if (error) throw error;
        return data ?? [];
      });
      return { venue, shows: shows.filter(isOn) };
    },
  });
}
