import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { EventWithVenue, FilterState } from "@/types";
import { nycToday } from "@/lib/dates";

export function useEvents(filters: FilterState) {
  return useQuery({
    queryKey: ["events", { date: filters.date, dateEnd: filters.dateEnd, eventTypes: filters.eventTypes, priceTypes: filters.priceTypes, timeOfDay: filters.timeOfDay, neighborhoods: filters.neighborhoods }],
    queryFn: async (): Promise<EventWithVenue[]> => {
      let query = supabase
        .from("events")
        .select("*, venues(*), event_analytics(*)")
        .gte("date", nycToday())
        .order("date", { ascending: true })
        .order("time_start", { ascending: true, nullsFirst: false });

      if (filters.date && filters.dateEnd) {
        query = query.gte("date", filters.date).lte("date", filters.dateEnd);
      } else if (filters.date) {
        query = query.eq("date", filters.date);
      }

      if (filters.eventTypes.length > 0) {
        const dbEventTypes = filters.eventTypes.flatMap(t =>
          t === "open_mic_jam" ? ["open_mic", "jam_session"] : [t]
        );
        query = query.in("event_type", dbEventTypes);
      }

      if (filters.priceTypes.length > 0) {
        query = query.in("price_type", filters.priceTypes);
      }

      const { data, error } = await query;
      if (error) throw error;

      // Shows the performer job found aren't music (e.g. a comedian's tour). Before the
      // performers migration the column doesn't exist, so nothing is hidden.
      let results = ((data as EventWithVenue[]) || []).filter((e) => !e.hidden_reason);

      // Filter out low-accuracy events: hide if downvotes >= 2 AND downvotes - upvotes >= 2
      results = results.filter((e) => {
        const analytics = Array.isArray((e as any).event_analytics)
          ? (e as any).event_analytics[0]
          : (e as any).event_analytics;
        if (!analytics) return true;
        const { downvotes = 0, upvotes = 0 } = analytics;
        return !(downvotes >= 2 && downvotes - upvotes >= 2);
      });

      // Client-side neighborhood filter
      if (filters.neighborhoods.length > 0) {
        results = results.filter((e) =>
          e.venues.neighborhood !== null && filters.neighborhoods.includes(e.venues.neighborhood)
        );
      }

      // Client-side time-of-day filter
      if (filters.timeOfDay.length > 0) {
        results = results.filter((e) => {
          if (!e.time_start) return true;
          const hour = parseInt(e.time_start.split(":")[0], 10);
          if (filters.timeOfDay.includes("afternoon") && hour >= 12 && hour < 18) return true;
          if (filters.timeOfDay.includes("evening") && hour >= 18 && hour < 23) return true;
          if (filters.timeOfDay.includes("late_night") && (hour >= 23 || hour < 5)) return true;
          return false;
        });
      }

      return results;
    },
  });
}
