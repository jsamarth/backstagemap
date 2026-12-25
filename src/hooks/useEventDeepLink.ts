import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { EVENT_COLUMNS, type EventWithVenue } from "@/types";
import { nycTonight } from "@/lib/dates";
import { endedLastNight } from "@/lib/eventFormat";

export function useEventDeepLink(
  eventId: string | null,
  venueId: string | null,
) {
  const eventQuery = useQuery({
    queryKey: ["event-deep-link", eventId],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<EventWithVenue | null> => {
      const { data, error } = await supabase
        .from("events")
        .select(`${EVENT_COLUMNS}, venues(*)`)
        .eq("id", eventId!)
        .maybeSingle();
      if (error) throw error;
      const event = (data as EventWithVenue) ?? null;
      return event && !event.hidden_reason ? event : null;
    },
    enabled: !!eventId,
  });

  const venueQuery = useQuery({
    queryKey: ["venue-deep-link", venueId],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<EventWithVenue[] | null> => {
      const { data, error } = await supabase
        .from("events")
        .select(`${EVENT_COLUMNS}, venues(*)`)
        .eq("venue_id", venueId!)
        .gte("date", nycTonight())
        .order("date", { ascending: true });
      if (error) throw error;
      return data ? (data as EventWithVenue[]).filter((e) => !e.hidden_reason && !endedLastNight(e)) : null;
    },
    enabled: !!venueId,
  });

  return {
    event: eventQuery.data ?? null,
    venueEvents: venueQuery.data ?? null,
    isLoading: eventQuery.isLoading || venueQuery.isLoading,
    eventNotFound: eventQuery.isSuccess && !eventQuery.data,
    venueNotFound: false,
  };
}
