import { useEffect, useMemo } from "react";
import { Column, Columns } from "@/components/Columns";
import { DayStrip } from "@/components/DayStrip";
import { FilterStrip } from "@/components/FilterStrip";
import { Highlight } from "@/components/Highlight";
import { LoadError } from "@/components/LoadError";
import { NoMatches } from "@/components/NoMatches";
import { PageHead } from "@/components/PageHead";
import { BARS_KEY } from "@/components/Price";
import { ShowCell } from "@/components/ShowCell";
import { ShowRow } from "@/components/ShowRow";
import { SortMenu } from "@/components/SortMenu";
import { SignInPrompt } from "@/components/SignInPrompt";
import { Skeleton } from "@/components/Skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useShows } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { distanceMiles } from "@/lib/distances";
import { countShows, longDay, nightName } from "@/lib/eventFormat";
import { countSight, dayAnalytics, filterAnalytics } from "@/lib/humanVisits";
import { filtersInWords, hourColumns, matches, TIMES_OF_DAY } from "@/lib/shows";
import { sortShows } from "@/lib/sorting";
import { H2 } from "@/lib/ui";

const SORTED = { distance: "by distance", price: "by price", name: "A to Z" };
const LOADING_HOURS = [12, 18, 19, 20, 21, 22, 23];

export default function TonightPage() {
  const { date, tonight, filters, isLooking, linkNote, sort, position } = useSite();
  const { shows, isLoading: isFetching, isLocked, isPreview, matchedCounts, availableStyles, loadFailed, retry } = useShows(date, date, true, { filters });
  const isLoading = isFetching || isLooking;
  const matching = useMemo(() => shows.filter((e) => matches(e, filters)), [shows, filters]);
  // The hours are already in order of time.
  const sorted = useMemo(() => (sort && sort !== "time" ? sortShows(matching, sort, position) : null), [matching, sort, position]);
  const { columns, untimed } = useMemo(() => hourColumns(matching), [matching]);
  useEffect(() => {
    if (!isLoading && !isLocked && !loadFailed) countSight("results_presented", { ...dayAnalytics(date), ...filterAnalytics(filters), result_count: matching.length });
  }, [date, filters, isLoading, isLocked, loadFailed, matching.length]);
  // Only times of day with shows, once we know them.
  const jumps = isLoading ? TIMES_OF_DAY : TIMES_OF_DAY.filter(({ key }) => columns.some((c) => c.opens === key));
  const night = nightName(date, tonight);
  usePageTitle(date === tonight ? "Live music tonight in NYC" : `Live music on ${longDay(date)}`);

  return (
    <>
      <PageHead
        title={`${night}, ${sort && sort !== "time" ? SORTED[sort] : "by the hour"}`}
        lead={
          isLoading
            ? [`Loading ${longDay(date)}.`]
            : loadFailed || isLocked
              ? [`${longDay(date)}.`]
              : [
                  linkNote,
                  isPreview ? `${countShows(matchedCounts?.[date] ?? 0)} matching on ${longDay(date)}. Showing ${matching.length} in this preview.` : `${countShows(matching.length)} on ${longDay(date)}.`,
                  filtersInWords(filters),
                  <>
                    <Highlight>Highlighted</Highlight> means free.
                  </>,
                  BARS_KEY,
                ]
        }
      >
        <DayStrip className="md:max-w-full max-md:-mx-4 max-md:mt-3.5 max-md:border-x-0" />
      </PageHead>
      <FilterStrip shows={shows} availableStyles={availableStyles}>
        {!sorted && jumps.length > 1 && <div role="group" aria-label="Jump to a time of day" className="grid auto-cols-fr grid-flow-col pr-4 md:hidden">
          {jumps.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              onClick={() => document.getElementById(key)?.scrollIntoView({ block: "start" })}
              className="min-h-11 text-center text-xl font-extrabold stretch-tight"
            >
              {label}
            </button>
          ))}
        </div>}
      </FilterStrip>
      {!isLoading && !loadFailed && !isLocked && matching.length > 1 && <SortMenu className="px-4 py-3 md:px-7" />}
      {isLoading ? (
        <Columns>
          {LOADING_HOURS.map((hour) => (
            <Column key={hour} big={hour % 12 || 12} small="PM">
              <Skeleton />
            </Column>
          ))}
        </Columns>
      ) : loadFailed ? (
        <LoadError onRetry={retry} />
      ) : isLocked ? (
        <div className="px-4 pb-16 pt-8 md:px-7 md:pb-20 md:pt-12">
          <SignInPrompt night={date} />
        </div>
      ) : matching.length === 0 && isPreview ? (
        <div className="px-4 pb-16 pt-8 md:px-7">
          <p className="pb-5">Nothing matches in this preview. Try changing the filters.</p>
          <SignInPrompt night={date} count={matchedCounts?.[date] ?? 0} shown={0} />
        </div>
      ) : matching.length === 0 ? (
        <NoMatches />
      ) : (
        <>
          {sorted ? (
            <ul className="max-w-[1240px] px-4 pb-9 md:px-7 md:pb-12">
              {sorted.map((e) => (
                <ShowRow key={e.id} show={e} miles={sort === "distance" && position ? distanceMiles(position, e.venues) : undefined} />
              ))}
            </ul>
          ) : <Columns>
            {columns.map(({ opens, hour, shows }) => (
              <Column key={hour} id={opens} big={hour % 12 || 12} small={hour < 12 ? "AM" : "PM"}>
                <ul>
                  {shows.map((e) => (
                    <ShowCell key={e.id} show={e} />
                  ))}
                </ul>
              </Column>
            ))}
          </Columns>}
          {!sorted && untimed.length > 0 && (
            <section className="border-t-4 px-4 pb-9 pt-6 md:px-7 md:pb-12">
              <h2 className={H2}>Start time not listed</h2>
              <p className="pb-4 pt-2">The venue doesn't say when these start. Check its page before you go.</p>
              <ul className="max-w-[1240px]">
                {untimed.map((e) => (
                  <ShowRow key={e.id} show={e} />
                ))}
              </ul>
            </section>
          )}
          {isPreview && <div className="border-t px-4 py-8 md:px-7">
            <SignInPrompt night={date} count={matchedCounts?.[date] ?? 0} shown={matching.length} />
          </div>}
        </>
      )}
    </>
  );
}
