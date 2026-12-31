import { isActuallyFree } from "@api/_lib/listingFacts";
import { useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { weekend } from "@api/_lib/topics";
import { Column, Columns } from "@/components/Columns";
import { FilterStrip } from "@/components/FilterStrip";
import { Highlight } from "@/components/Highlight";
import { JumpRow } from "@/components/JumpRow";
import { LoadError } from "@/components/LoadError";
import { NoMatches } from "@/components/NoMatches";
import { PageHead } from "@/components/PageHead";
import { BARS_KEY } from "@/components/Price";
import { ShowCell } from "@/components/ShowCell";
import { Skeleton } from "@/components/Skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useShows } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { addDaysISO } from "@/lib/dates";
import { countShows, monthDay, shortDay, sortEvents } from "@/lib/eventFormat";
import { countSight, dayAnalytics, filterAnalytics } from "@/lib/humanVisits";
import { filtersInWords, matches } from "@/lib/shows";
import type { EventWithVenue } from "@/types";

const SHOWN = 6;

/** A few shows for a busy night: free ones first, then back in order of start time. */
const sample = (shows: EventWithVenue[]) =>
  sortEvents([...shows].sort((a, b) => Number(isActuallyFree(b)) - Number(isActuallyFree(a))).slice(0, SHOWN));

export default function WeekPage() {
  const { tonight, filters, isLooking, setDate, openSheet } = useSite();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const isWeekend = params.get("weekend") === "1";
  const range = isWeekend ? weekend(tonight) : { start: tonight, end: addDaysISO(tonight, 6) };
  const first = range.start, last = range.end;
  const { shows, isLoading: isFetching, isLimited, variant, matchedCounts, availableStyles, loadFailed, retry } = useShows(first, last, true, { filters });
  // While a link looks for a night that fits, it may still drop its filters.
  const isLoading = isFetching || isLooking;
  const nights = useMemo(
    () => Array.from({ length: Math.round((Date.parse(last) - Date.parse(first)) / 86_400_000) + 1 }, (_, i) => {
      const night = addDaysISO(first, i);
      return { night, shows: shows.filter((e) => e.date === night && matches(e, filters)) };
    }),
    [shows, first, last, filters],
  );
  usePageTitle(isWeekend ? "Live music this weekend in NYC" : "Live music this week in NYC");
  // Nights with nothing on aren't mentioned, once we know. A guest in the control group isn't told how many a night has.
  const listed = isLoading ? nights : nights.filter(({ night, shows }) =>
    isLimited && night > tonight ? variant !== "preview" || !matchedCounts || (matchedCounts[night] ?? 0) > 0 : shows.length > 0);
  const resultCount = nights.reduce((sum, night) => sum + night.shows.length, 0);
  useEffect(() => {
    if (!isLoading && !loadFailed) countSight("results_presented", { ...filterAnalytics(filters), result_count: resultCount });
  }, [isLoading, loadFailed, filters, resultCount]);
  const fullCount = matchedCounts ? nights.reduce((sum, night) => sum + (night.night > tonight ? matchedCounts[night.night] ?? 0 : 0), 0) : undefined;
  const shownCount = nights.reduce((sum, night) => sum + (night.night > tonight ? Math.min(SHOWN, night.shows.length) : 0), 0);
  useEffect(() => {
    if (!isLoading && !loadFailed && isLimited) {
      const details = { ...dayAnalytics(last), ...filterAnalytics(filters), result_count: fullCount, preview_shown: shownCount };
      countSight("sign_in_needed", details);
      countSight("gate_exposure", details);
    }
  }, [isLimited, isLoading, loadFailed, last, filters, fullCount, shownCount]);

  return (
    <>
      <PageHead
        title={isWeekend ? "This weekend, night by night" : "This week, night by night"}
        lead={[
          first === last ? `${monthDay(first)}.` : `${monthDay(first)} to ${monthDay(last)}.`,
          filtersInWords(filters),
          <>
            <Highlight>Highlighted</Highlight> means free.
          </>,
          BARS_KEY,
        ]}
      />
      <FilterStrip shows={shows} availableStyles={availableStyles}>
        {!loadFailed && <JumpRow label="Jump to a day" jumps={listed.map(({ night }) => ({ id: `night-${night}`, label: shortDay(night).split(" ")[0] }))} />}
      </FilterStrip>
      {loadFailed ? (
        <LoadError onRetry={retry} />
      ) : listed.length === 0 ? (
        <NoMatches nights={isWeekend ? "weekend" : "week"} />
      ) : (
        <Columns>
          {listed.map(({ night, shows }) => {
            const [day, number] = shortDay(night).split(" ");
            return (
              <Column key={night} id={`night-${night}`} big={day} small={number} compact>
                {isLoading ? (
                  <Skeleton />
                ) : isLimited && night > tonight ? (
                  <div className="max-md:pt-4 md:border-t md:pt-3">
                    {variant === "preview" && matchedCounts && <p className="font-bold">{countShows(matchedCounts[night] ?? 0)} matching</p>}
                    {shows.length > 0 && <>
                      <p className="pt-1 text-sm text-muted-foreground">Preview: showing {shows.length}</p>
                      <ul>{sample(shows).map((e) => <ShowCell key={e.id} show={e} />)}</ul>
                    </>}
                    <button
                      type="button"
                      onClick={() => {
                        setDate(night);
                        openSheet({ name: "account" });
                      }}
                      className="min-h-11 text-left font-bold underline underline-offset-[3px]"
                    >
                      {shows.length > 0 ? "Unlock full lineup" : "Sign in to see them"}
                    </button>
                  </div>
                ) : (
                  <>
                    <ul>
                      {sample(shows).map((e) => (
                        <ShowCell key={e.id} show={e} />
                      ))}
                    </ul>
                    <button
                      type="button"
                      onClick={() => {
                        setDate(night);
                        navigate("/tonight");
                      }}
                      className="min-h-11 text-left font-bold underline underline-offset-[3px]"
                    >
                      {shows.length > SHOWN ? `All ${countShows(shows.length)}` : "Open this night"}
                    </button>
                  </>
                )}
              </Column>
            );
          })}
        </Columns>
      )}
    </>
  );
}
