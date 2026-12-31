import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { byEvent } from "@api/_lib/eventDates";
import { findVenues } from "@api/_lib/venueList";
import { LoadError } from "@/components/LoadError";
import { ShowRow } from "@/components/ShowRow";
import { SortMenu } from "@/components/SortMenu";
import { SignInPrompt } from "@/components/SignInPrompt";
import { Skeleton } from "@/components/Skeleton";
import { cameBackWith } from "@/lib/account";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useShows, useVenues } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { distanceMiles } from "@/lib/distances";
import { countHumanAction } from "@/lib/humanVisits";
import { byVenue, searchShows } from "@/lib/shows";
import { inOrder } from "@/lib/sorting";
import { H1, H2, LINK, option } from "@/lib/ui";
import { venuePath } from "@/lib/utils";

const MOST_SHOWS = 40;
const MOST_VENUES = 8;
/** A pause this long means the visitor has finished typing. */
const TYPED_MS = 1500;

export default function SearchPage() {
  const { tonight, sort, position } = useSite();
  // Kept with the page's history, so going back from a show returns to the same results. Not in the
  // address: analytics tools read that, and would take every letter typed for another page.
  const { state } = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState<string>(state?.query ?? cameBackWith?.searchQuery ?? "");
  useEffect(() => {
    if (cameBackWith?.searchQuery !== undefined) {
      delete cameBackWith.searchQuery;
      navigate(".", { replace: true, state: { query } });
    }
  // Restore once, on the OAuth return.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const asked = useDeferredValue(query);
  const searching = asked.trim() !== "";
  // A guest search sends the actual question in a body, so a matching event is selected before
  // sampling. The full search still stays on the signed-in device.
  const [wanted, setWanted] = useState(asked);
  useEffect(() => {
    const timer = setTimeout(() => setWanted(asked), 250);
    return () => clearTimeout(timer);
  }, [asked]);
  const { shows, isLoading: showsLoading, isLimited, matchedCounts, loadFailed, retry } = useShows(tonight, null, searching, { search: wanted });
  // A venue can be found on any day, even when the calendar is previewed.
  const everyVenue = useVenues();
  usePageTitle("Search live music in NYC");

  const matching = useMemo(() => byEvent(searchShows(shows, asked)), [shows, asked]);
  // A show that repeats takes the place of its next date.
  const found = useMemo(() => {
    if (!sort) return matching;
    const order = inOrder(sort, position);
    return [...matching].sort(([a], [b]) => order(a, b));
  }, [matching, sort, position]);
  const venues = useMemo(
    () => findVenues<{ id: string; name: string }>(everyVenue.data ?? byVenue(shows).map((v) => v.venue), asked).slice(0, MOST_VENUES),
    [everyVenue.data, shows, asked],
  );
  const isLoading = showsLoading || everyVenue.isLoading || (isLimited && asked !== wanted);
  const ready = searching && !isLoading && !loadFailed;
  const nothing = !found.length && !venues.length;

  useEffect(() => {
    if (!ready) return;
    const done = setTimeout(
      () => countHumanAction(nothing ? "search_empty" : "search", { result_count: found.length + venues.length, query_length: Math.min(asked.trim().length, 1000) }),
      TYPED_MS,
    );
    return () => clearTimeout(done);
  }, [ready, nothing, asked, found.length, venues.length]);

  return (
    <div className="max-w-[1240px] px-4 pb-9 pt-7 md:px-7 md:pb-12">
      <h1 className={`${H1} pb-5`}>Search</h1>
      <input
        type="search"
        autoFocus
        aria-label="Search artists, venues and neighborhoods"
        data-clarity-mask="true"
        placeholder="Artist, venue or area"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          navigate(".", { replace: true, state: { query: e.target.value } });
        }}
        className="w-full rounded-none border-[1.5px] border-foreground bg-background px-3.5 py-[13px] text-2xl font-extrabold stretch-tight placeholder:text-muted-foreground md:text-[32px]"
      />
      {!searching && (
        <Link to="/venues" className={`${LINK} mt-4 inline-flex min-h-11 items-center`}>
          See all venues
        </Link>
      )}
      {loadFailed ? (
        <div className="-mx-4 md:-mx-7">
          <LoadError onRetry={retry} />
        </div>
      ) : (
        searching &&
        (isLoading ? (
          <div className="pt-9">
            <Skeleton />
          </div>
        ) : (
          <>
            {venues.length > 0 && (
              <section className="pt-9">
                <h2 className={`${H2} pb-4`}>Venues</h2>
                <div className="flex flex-wrap gap-1.5">
                  {venues.map((venue) => (
                    <Link key={venue.id} to={venuePath(venue)} onClick={() => countHumanAction("open_venue", { venue_id: venue.id })} className={`${option(false)} inline-flex items-center`}>
                      {venue.name}
                    </Link>
                  ))}
                </div>
              </section>
            )}
            {found.length > 0 && (
              <section aria-label="Shows" className="pt-9">
                <h2 className={`${H2} pb-4`}>
                  {found.length} {isLimited ? "" : "upcoming "}{found.length === 1 ? "show" : "shows"}{isLimited ? " in this preview" : ""}
                </h2>
                {isLimited && matchedCounts && <p className="pb-3 text-sm text-muted-foreground">
                  {Object.values(matchedCounts).reduce((sum, n) => sum + n, 0)} matching occurrences across preview nights.
                </p>}
                {found.length > 1 && <SortMenu usual="Date" className="pb-4" />}
                <ul>
                  {found.slice(0, MOST_SHOWS).map((dates) => (
                    <ShowRow key={dates[0].id} show={dates[0]} dates={dates} dated miles={sort === "distance" && position ? distanceMiles(position, dates[0].venues) : undefined} />
                  ))}
                </ul>
                {found.length > MOST_SHOWS && <p className="border-t pt-4">These are the first {MOST_SHOWS}. Add a word to narrow it down.</p>}
              </section>
            )}
            {nothing && (
              <p className="max-w-[700px] pt-9 text-lg">
                Nothing {isLimited ? "in this preview" : "coming up"} matches that. Try a venue name, an artist or a neighborhood.
              </p>
            )}
            {isLimited && (
              <div className="pt-9">
                <SignInPrompt title="Search every coming night" />
              </div>
            )}
          </>
        ))
      )}
    </div>
  );
}
