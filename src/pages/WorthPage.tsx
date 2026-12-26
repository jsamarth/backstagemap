import { useMemo } from "react";
import { Link } from "react-router-dom";
import { LoadError } from "@/components/LoadError";
import { PageHead } from "@/components/PageHead";
import { ShowName } from "@/components/ShowName";
import { Skeleton } from "@/components/Skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useShows } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { addDaysISO } from "@/lib/dates";
import { dayLabel, longDay, priceLabel, timesLabel } from "@/lib/eventFormat";
import { countHumanAction } from "@/lib/humanVisits";
import { bestOfEachNight, placeOf, styleLabel } from "@/lib/shows";
import { showPath } from "@/lib/utils";

export default function WorthPage() {
  const { tonight } = useSite();
  const last = addDaysISO(tonight, 6);
  const { shows, isLoading, loadFailed, retry } = useShows(tonight, last);
  const best = useMemo(
    () => bestOfEachNight(shows, Array.from({ length: 7 }, (_, i) => addDaysISO(tonight, i))),
    [shows, tonight],
  );
  usePageTitle("Worth going out for this week");

  return (
    <>
      <PageHead
        title="Worth going out for"
        lead={`One show a night, ${longDay(tonight)} to ${longDay(last)}. Chosen automatically from the listings, with free shows and regular music rooms first.`}
      />
      {loadFailed ? (
        <LoadError onRetry={retry} />
      ) : (
        <ul className="max-w-[1240px] px-4 pb-9 md:px-7 md:pb-12">
          {isLoading && <Skeleton shows={7} />}
          {best.map((e) => {
            const [day, date] = dayLabel(e.date).split(", ");
            const time = timesLabel(e);
            return (
              <li key={e.id} className="grid grid-cols-[78px_minmax(0,1fr)] items-start gap-2 border-t py-[18px] md:grid-cols-[170px_minmax(0,1fr)] md:gap-6">
                <p className="text-[42px] font-extrabold leading-[.86] stretch-narrow md:text-[64px]">
                  {day}
                  <span className="mt-2 block text-sm stretch-normal md:text-lg">{date}</span>
                </p>
                <Link to={showPath(e)} onClick={() => countHumanAction("open_show")} className="group grid gap-1 md:grid-cols-[1fr_auto] md:gap-5">
                  <span className="[overflow-wrap:anywhere]">
                    <ShowName show={e} className="text-[22px] md:text-[28px]" />
                    <span className="mt-0.5 block">
                      {styleLabel(e)} at {e.venues.name}, {placeOf(e)}.{time && ` Starts at ${time}.`}
                    </span>
                  </span>
                  <span className="font-bold">{priceLabel(e)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
