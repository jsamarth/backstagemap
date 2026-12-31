import { useDeferredValue, useState } from "react";
import { Link } from "react-router-dom";
import { VENUES_TITLE, findVenues, venuesByArea } from "@api/_lib/venueList";
import { LoadError } from "@/components/LoadError";
import { PageHead } from "@/components/PageHead";
import { Skeleton } from "@/components/Skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useVenues } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { dayLabel } from "@/lib/eventFormat";
import { countHumanAction } from "@/lib/humanVisits";
import { H2 } from "@/lib/ui";
import { venuePath } from "@/lib/utils";

export default function VenuesPage() {
  const { tonight } = useSite();
  const { data: venues, isLoadingError, isPending, isPaused, refetch } = useVenues();
  const [query, setQuery] = useState("");
  const asked = useDeferredValue(query);
  usePageTitle(VENUES_TITLE);

  if (isLoadingError || (isPending && isPaused)) return <LoadError onRetry={() => void refetch()} />;
  const shown = asked.trim() ? findVenues(venues ?? [], asked) : (venues ?? []);
  return (
    <>
      <PageHead title="Venues" lead={venues ? [`${venues.length} venues with shows coming up.`] : ["Loading venues."]}>
        <input
          type="search"
          aria-label="Find a venue"
          data-clarity-mask="true"
          placeholder="Find a venue"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded-none border-[1.5px] border-foreground bg-background px-3.5 py-2.5 text-xl font-bold placeholder:text-muted-foreground max-md:mt-4 md:w-80"
        />
      </PageHead>
      <div className="px-4 pb-9 md:px-7 md:pb-12">
        {isPending && <Skeleton />}
        {venues && !shown.length && <p className="text-lg">{asked.trim() ? "No venue with shows coming up has that name." : "No venue has shows coming up right now."}</p>}
        {venuesByArea(shown).map(({ borough, count, areas }) => (
          <section key={borough} className="pt-6">
            <h2 className={`${H2} pb-4`}>
              {borough} <span className="font-normal text-muted-foreground">{count}</span>
            </h2>
            <div className="gap-x-10 md:columns-2 xl:columns-3">
              {areas.map((area) => (
                <section key={area.name} className="pb-6">
                  <h3 className="break-after-avoid pb-1.5 text-xl font-extrabold leading-tight stretch-tight">{area.name}</h3>
                  <ul>
                    {area.venues.map((venue) => (
                      <li key={venue.id} className="break-inside-avoid border-t">
                        <Link
                          to={venuePath(venue)}
                          onClick={() => countHumanAction("open_venue", { venue_id: venue.id })}
                          className="group flex min-h-11 items-center justify-between gap-3 py-2"
                        >
                          <span className="min-w-0 font-bold [overflow-wrap:anywhere] group-hover:underline">{venue.name}</span>
                          <span className="flex-none text-sm">{venue.next === tonight ? "Tonight" : `Next: ${dayLabel(venue.next)}`}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
