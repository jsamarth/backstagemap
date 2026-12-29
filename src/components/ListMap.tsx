import { useState } from "react";
import { Link } from "react-router-dom";
import { AreaMap } from "@/components/AreaMap";
import { useSite } from "@/hooks/useSite";
import { countShows } from "@/lib/eventFormat";
import { countHumanAction } from "@/lib/humanVisits";
import { byVenue, matches } from "@/lib/shows";
import { venuePath } from "@/lib/utils";
import type { EventWithVenue, Venue } from "@/types";

const NO_VENUES: Venue[] = [];

interface ListMapProps {
  /** The page's shows, before filters. */
  shows: EventWithVenue[];
  isLoading: boolean;
  /** What the numbers count, such as "Shows this week". */
  label: string;
}

/** The map above a list. Picking a neighborhood filters the list below, as the Filters button would. */
export function ListMap({ shows, isLoading, label }: ListMapProps) {
  const { filters, setFilters } = useSite();
  const [venueId, setVenueId] = useState<string | null>(null);
  // The map keeps counting every neighborhood after one is picked, so it's easy to try the next.
  const everywhere = shows.filter((e) => matches(e, { ...filters, areas: [] }));
  const picked = byVenue(everywhere).find((g) => g.venue.id === venueId);

  const pickAreas = (areas: string[]) => {
    countHumanAction("use_map");
    setVenueId(null);
    setFilters({ ...filters, areas });
  };
  const pickVenue = (id: string) => {
    if (id !== venueId) countHumanAction("pick_venue");
    setVenueId(id === venueId ? null : id);
  };

  // An empty map would only push "nothing matches" down the page.
  if (!isLoading && !everywhere.length) return null;
  return (
    <section aria-label="Map" className="relative h-[260px] border-b md:h-[clamp(260px,42dvh,460px)]">
      <AreaMap
        shows={everywhere}
        quietVenues={NO_VENUES}
        areas={filters.areas}
        onPickArea={(area) => pickAreas([area])}
        venueId={venueId}
        onPickVenue={pickVenue}
        inPage
      />
      <div className="pointer-events-none absolute left-3 top-3 z-[4] flex flex-col items-start gap-1.5 md:left-7">
        <p className="bg-foreground px-2 py-1 text-sm font-bold text-background">{label}</p>
        {filters.areas.length > 0 && (
          <button
            type="button"
            onClick={() => pickAreas([])}
            className="pointer-events-auto min-h-11 border-[1.5px] border-foreground bg-background px-4 font-bold"
          >
            Show all neighborhoods
          </button>
        )}
      </div>
      {picked && (
        <div className="absolute bottom-3 left-3 right-16 z-[4] w-fit border-2 border-foreground bg-background px-3.5 pt-2.5 md:left-7">
          <p className="font-extrabold leading-tight">{picked.venue.name}</p>
          <Link
            to={venuePath(picked.venue)}
            onClick={() => countHumanAction("open_venue")}
            className="inline-flex min-h-11 items-center font-bold underline underline-offset-[3px]"
          >
            See {countShows(picked.shows.length)}
          </Link>
        </div>
      )}
    </section>
  );
}
