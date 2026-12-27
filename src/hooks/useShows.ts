import { useQuery } from "@tanstack/react-query";
import type { PostgrestError } from "@supabase/supabase-js";
import { eventTypeFrom, genresIn, isListed } from "@api/_lib/listingFacts";
import { fallbackGenres } from "@api/_lib/musicVenues";
import { useAccount } from "@/hooks/useAccount";
import { supabase } from "@/integrations/supabase/client";
import { SIGN_IN_ON, signOut } from "@/lib/account";
import { nycTonight } from "@/lib/dates";
import { hasEnded } from "@api/_lib/nights";
import { fetchAllPages } from "@/lib/fetchAllPages";
import { EVENT_COLUMNS, EVENT_COLUMNS_BEFORE_SHOW_FACTS, VENUE_COLUMNS, type EventWithVenue, type Venue } from "@/types";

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

async function readApi<T>(path: string, headers?: HeadersInit): Promise<T> {
  const res = await fetch(path, { headers });
  // The server no longer accepts this browser's session, so the page goes back to what everyone sees.
  if (res.status === 401) await signOut();
  if (!res.ok) throw new Error(`Shows didn't load: ${res.status}`);
  return res.json();
}

/** `full` goes past tonight, which needs an account. */
async function readShared(from: string, to: string | null, full: boolean): Promise<EventWithVenue[]> {
  const range = `from=${from}${to ? `&to=${to}` : ""}`;
  if (!full) return (await readApi<EventWithVenue[]>(`/api/shows?${range}`)).map(withGenres);
  const { data } = await supabase.auth.getSession();
  const shows = await readApi<EventWithVenue[]>(`/api/shows?${range}&full=1`, { Authorization: `Bearer ${data.session?.access_token ?? ""}` });
  return shows.map(withGenres);
}

/** Leaves out what isn't live music, and what is already over. */
const isOn = (e: EventWithVenue) =>
  isListed(e) && !hasEnded(e);

/**
 * Shows from one date to another, or every show from a date on when `to` is null. Without an account
 * the list stops at tonight. The server and the database hold to that too.
 */
export function useShows(from: string, asked: string | null, enabled = true) {
  const account = useAccount();
  const tonight = nycTonight();
  const needsAccount = SIGN_IN_ON && (!asked || asked > tonight);
  const isLimited = needsAccount && account === null;
  const isLocked = isLimited && from > tonight;
  const isChecking = needsAccount && account === undefined;
  const to = isLimited ? tonight : asked;
  const result = useQuery({
    queryKey: ["shows", from, to],
    enabled: enabled && !isLocked && !isChecking,
    staleTime: FIVE_MINUTES,
    queryFn: async () => {
      if (HAS_SHARED_SHOWS) return (await readShared(from, to, needsAccount && !isLimited)).filter(isOn);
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
    isLoading: (enabled && isChecking) || (result.isLoading && !result.isPaused),
    /** Later nights were asked for and left out, because the visitor has no account. */
    isLimited,
    /** Every night asked for was left out. */
    isLocked,
    // The database failed, or the visitor is offline. Not the same as no shows.
    loadFailed: result.isLoadingError || (result.isPending && result.isPaused),
    retry: () => void result.refetch(),
  };
}

export type ShowsResult = ReturnType<typeof useShows>;

/** How many shows each coming night has, to say what an account opens. Undefined when that isn't known. */
export function useNightCounts(enabled: boolean): Record<string, number> | undefined {
  return useQuery({
    queryKey: ["night counts"],
    enabled: enabled && (HAS_SHARED_SHOWS || !!import.meta.env.VITE_SAMPLE_DATA),
    staleTime: FIVE_MINUTES,
    queryFn: async () => {
      if (HAS_SHARED_SHOWS) return readApi<Record<string, number>>("/api/shows?counts=1");
      const { sampleCounts } = await import("@/lib/sampleData");
      return sampleCounts();
    },
  }).data;
}

/** One show, or null when it is gone or hidden. */
export function useShow(id: string) {
  return useQuery({
    queryKey: ["show", id],
    staleTime: FIVE_MINUTES,
    queryFn: async () => {
      if (HAS_SHARED_SHOWS) {
        const show = await readApi<EventWithVenue | null>(`/api/listing?show=${encodeURIComponent(id)}`);
        return show && withGenres(show);
      }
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
      if (HAS_SHARED_SHOWS) {
        const found = await readApi<{ venue: Venue; shows: EventWithVenue[] } | null>(`/api/listing?venue=${encodeURIComponent(id)}`);
        return found && { venue: found.venue, shows: found.shows.map(withGenres).filter(isOn) };
      }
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
