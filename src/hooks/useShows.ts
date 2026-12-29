import { useQuery } from "@tanstack/react-query";
import { isListed } from "@api/_lib/listingFacts";
import { comingVenues, type ListedVenue } from "@api/_lib/venueList";
import { useAccount } from "@/hooks/useAccount";
import { supabase } from "@/integrations/supabase/client";
import { SIGN_IN_ON, signOut } from "@/lib/account";
import { nycTonight } from "@/lib/dates";
import { hasEnded } from "@api/_lib/nights";
import { fetchAllPages } from "@/lib/fetchAllPages";
import { readShows, withGenres } from "@/lib/readShows";
import { VENUE_COLUMNS, type EventWithVenue, type Venue } from "@/types";

const FIVE_MINUTES = 5 * 60 * 1000;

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
      const rows = await readShows((columns) =>
        fetchAllPages((first, last) => {
          let query = supabase
            .from("shows")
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
      const rows = await readShows(async (columns) => {
        const { data, error } = await supabase.from("shows").select(columns).eq("id", id).returns<EventWithVenue[]>();
        // 22P02: the link holds something that isn't an id.
        if (error?.code === "22P02") return [];
        if (error) throw error;
        return data ?? [];
      });
      return rows.find((e) => !e.hidden_reason) ?? null;
    },
  });
}

/** One date of an event that repeats. */
export type EventDate = Pick<EventWithVenue, "id" | "event_name" | "date">;

/** The coming dates of an event that repeats, this one included. Empty until they are known, and for a single show. */
export function useEventDates(recurringId: string | null | undefined): EventDate[] {
  const { data } = useQuery({
    queryKey: ["event dates", recurringId],
    enabled: !!recurringId,
    staleTime: FIVE_MINUTES,
    queryFn: async () => {
      if (HAS_SHARED_SHOWS) return (await readApi<EventDate[] | null>(`/api/listing?dates=${encodeURIComponent(recurringId!)}`)) ?? [];
      const { data, error } = await supabase
        .from("shows")
        .select("id, event_name, date")
        .eq("recurring_id", recurringId!)
        .gte("date", nycTonight())
        .is("hidden_reason", null)
        .order("date")
        .returns<EventDate[]>();
      if (error) throw error;
      return data ?? [];
    },
  });
  return data ?? [];
}

/** Every venue with a show coming up on any date, by name. Open to everyone, like the venues' own pages. */
export function useVenues() {
  return useQuery({
    queryKey: ["venues"],
    staleTime: FIVE_MINUTES,
    queryFn: () => (HAS_SHARED_SHOWS ? readApi<ListedVenue[]>("/api/listing?venues=1") : comingVenues(supabase, nycTonight(), new Date())),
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
      const shows = await readShows(async (columns) => {
        const { data, error } = await supabase
          .from("shows")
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
