import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Column, Columns, NothingHere } from "@/components/Columns";
import { FilterStrip } from "@/components/FilterStrip";
import { Highlight } from "@/components/Highlight";
import { ListMap } from "@/components/ListMap";
import { LoadError } from "@/components/LoadError";
import { PageHead } from "@/components/PageHead";
import { BARS_KEY } from "@/components/Price";
import { ShowCell } from "@/components/ShowCell";
import { Skeleton } from "@/components/Skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useNightCounts, useShows } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { addDaysISO } from "@/lib/dates";
import { countShows, monthDay, shortDay, sortEvents } from "@/lib/eventFormat";
import { filtersInWords, matches } from "@/lib/shows";
import type { EventWithVenue } from "@/types";

const SHOWN = 6;

/** A few shows for a busy night: free ones first, then back in order of start time. */
const sample = (shows: EventWithVenue[]) =>
  sortEvents([...shows].sort((a, b) => Number(b.price_type === "free") - Number(a.price_type === "free")).slice(0, SHOWN));

export default function WeekPage() {
  const { tonight, filters, setDate, openSheet } = useSite();
  const navigate = useNavigate();
  const last = addDaysISO(tonight, 6);
  const { shows, isLoading, isLimited, loadFailed, retry } = useShows(tonight, last);
  const counts = useNightCounts(isLimited);
  const nights = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const night = addDaysISO(tonight, i);
        return { night, shows: shows.filter((e) => e.date === night && matches(e, filters)) };
      }),
    [shows, tonight, filters],
  );
  usePageTitle("Live music this week in NYC");

  return (
    <>
      <PageHead
        title="This week, night by night"
        lead={[
          `${monthDay(tonight)} to ${monthDay(last)}.`,
          filtersInWords(filters),
          <>
            <Highlight>Highlighted</Highlight> means free.
          </>,
          BARS_KEY,
        ]}
      />
      <FilterStrip shows={shows} />
      {!loadFailed && <ListMap shows={shows} isLoading={isLoading} label={isLimited ? "Shows tonight" : "Shows this week"} />}
      {loadFailed ? (
        <LoadError onRetry={retry} />
      ) : (
        <Columns>
          {nights.map(({ night, shows }) => {
            const [day, number] = shortDay(night).split(" ");
            return (
              <Column key={night} big={day} small={number} compact>
                {isLoading ? (
                  <Skeleton />
                ) : isLimited && night > tonight ? (
                  <div className="max-md:pt-4 md:border-t md:pt-3">
                    {counts && <p>{countShows(counts[night] ?? 0)}</p>}
                    <button
                      type="button"
                      onClick={() => openSheet({ name: "account" })}
                      className="min-h-11 text-left font-bold underline underline-offset-[3px]"
                    >
                      Sign in to see them
                    </button>
                  </div>
                ) : (
                  <>
                    {shows.length ? (
                      <ul>
                        {sample(shows).map((e) => (
                          <ShowCell key={e.id} show={e} />
                        ))}
                      </ul>
                    ) : (
                      <NothingHere>Nothing matches</NothingHere>
                    )}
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
