import { queryOptions, useQueries, useQuery } from "@tanstack/react-query";
import { isListed } from "@api/_lib/listingFacts";
import { comingVenues, type ListedVenue } from "@api/_lib/venueList";
import { useAccount } from "@/hooks/useAccount";
import { supabase } from "@/integrations/supabase/client";
import { SIGN_IN_ON, signOut, type Account } from "@/lib/account";
import { nycTonight } from "@/lib/dates";
import { hasEnded } from "@api/_lib/nights";
import { buildPreview, capPreviewRows, EMPTY_PREVIEW, previewLastNight, type PreviewOptions, type PreviewResult } from "@api/_lib/previewShows";
import { gateVariant } from "@/lib/gateExperiment";
import { fetchAllPages } from "@/lib/fetchAllPages";
import { readShows, withGenres } from "@/lib/readShows";
import { VENUE_COLUMNS, type EventWithVenue, type Venue } from "@/types";

const FIVE_MINUTES = 5 * 60 * 1000;

// The real site reads lists of shows through api/shows.ts, which visitors share. `bun run dev` doesn't
// run api/, and previews with made-up shows have no database behind it, so those ask directly.
const HAS_SHARED_SHOWS = import.meta.env.PROD && !import.meta.env.VITE_SAMPLE_DATA;

async function readApi<T>(path: string, headers?: HeadersInit, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers });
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

/** Shows from one date to another, or every show from a date on when `asked` is null.
 * The server returns filtered preview rows/counts for guests, and the full calendar only with auth. */
export function useShows(from: string, asked: string | null, enabled = true, options: PreviewOptions = {}) {
  const account = useAccount();
  const tonight = nycTonight();
  const variant = gateVariant();
  const needsAccount = SIGN_IN_ON && (!asked || asked > tonight);
  const isLimited = needsAccount && account === null;
  const last = previewLastNight(tonight, variant);
  const isLocked = isLimited && from > last;
  const isPreview = isLimited && !isLocked;
  const isChecking = needsAccount && account === undefined;
  const to = isLimited && (!asked || asked > last) ? last : asked;
  const result = useQuery({
    // Guests and signed-in users must never share a query cache entry, even when the range is identical.
    queryKey: ["shows", from, to, account?.id ?? null, isPreview ? { ...options, variant } : null],
    enabled: enabled && !isLocked && !isChecking,
    staleTime: FIVE_MINUTES,
    queryFn: async (): Promise<PreviewResult> => {
      if (isPreview && HAS_SHARED_SHOWS) {
        const path = `/api/shows?preview=1&from=${from}${to ? `&to=${to}` : ""}`;
        const wanted = { ...options, variant };
        const value = options.search === undefined
          ? await readApi<PreviewResult>(`${path}&options=${encodeURIComponent(JSON.stringify(wanted))}`)
          : await readApi<PreviewResult>(path, { "Content-Type": "application/json" }, { method: "POST", body: JSON.stringify(wanted) });
        return { ...value, shows: value.shows.map(withGenres).filter(isOn) };
      }
      const rows = HAS_SHARED_SHOWS
        ? await readShared(from, to, needsAccount && !isLimited)
        : await readShows((columns) =>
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
      return isPreview
        ? buildPreview(rows, tonight, from, to, { ...options, variant })
        : { ...EMPTY_PREVIEW, shows: rows.filter(isOn) };
    },
  });
  // Disabled queries can have a cached value. Never expose one while auth is being checked or a night is locked.
  const data = isLocked || isChecking || !enabled ? undefined : result.data;
  return {
    shows: data?.shows ?? [],
    isLoading: (enabled && isChecking) || (result.isLoading && !result.isPaused),
    /** A full upcoming calendar requires an account. */
    isLimited,
    /** The request includes future nights for which only a preview is available. */
    isPreview,
    /** The requested day lies beyond the guest preview window, or this is the control cohort. */
    isLocked,
    matchedCounts: isPreview ? data?.counts : undefined,
    previewAreas: isPreview ? data?.areaCounts : undefined,
    availableAreas: isPreview ? data?.areas : undefined,
    availableStyles: isPreview ? data?.styles : undefined,
    variant,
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
  const account = useAccount();
  const variant = gateVariant();
  const today = nycTonight();
  const { data } = useQuery({
    queryKey: ["event dates", recurringId, account?.id ?? null, variant],
    enabled: !!recurringId && account !== undefined,
    staleTime: FIVE_MINUTES,
    queryFn: async () => {
      if (HAS_SHARED_SHOWS) {
        const path = `/api/listing?dates=${encodeURIComponent(recurringId!)}`;
        if (!account) return (await readApi<EventDate[] | null>(`${path}&variant=${variant}`)) ?? [];
        const { data } = await supabase.auth.getSession();
        return (await readApi<EventDate[] | null>(`${path}&full=1`, { Authorization: `Bearer ${data.session?.access_token ?? ""}` })) ?? [];
      }
      const { data, error } = await supabase
        .from("shows")
        .select("id, event_name, date")
        .eq("recurring_id", recurringId!)
        .gte("date", today)
        .is("hidden_reason", null)
        .order("date")
        .returns<EventDate[]>();
      if (error) throw error;
      return SIGN_IN_ON && !account ? capPreviewRows(data ?? [], today, variant) : data ?? [];
    },
  });
  return account === undefined ? [] : data ?? [];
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
  return useQuery(venueQuery(id, useAccount(), enabled));
}

/** Several venues at once, in the order asked. */
export function useVenuesById(ids: string[]) {
  const account = useAccount();
  return useQueries({ queries: ids.map((id) => venueQuery(id, account, true)) });
}

function venueQuery(id: string, account: Account | null | undefined, enabled: boolean) {
  const variant = gateVariant();
  return queryOptions({
    queryKey: ["venue", id, account?.id ?? null, variant],
    enabled: enabled && account !== undefined,
    staleTime: FIVE_MINUTES,
    queryFn: async () => {
      if (HAS_SHARED_SHOWS) {
        const path = `/api/listing?venue=${encodeURIComponent(id)}`;
        const { data } = account ? await supabase.auth.getSession() : { data: { session: null } };
        const found = await readApi<{ venue: Venue; shows: EventWithVenue[] } | null>(
          account ? `${path}&full=1` : `${path}&variant=${variant}`,
          account ? { Authorization: `Bearer ${data.session?.access_token ?? ""}` } : undefined,
        );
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
      const on = shows.filter(isOn);
      return { venue, shows: SIGN_IN_ON && !account ? capPreviewRows(on, nycTonight(), variant) : on };
    },
  });
}
