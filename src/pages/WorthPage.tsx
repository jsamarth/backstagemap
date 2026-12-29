import { useMemo } from "react";
import { Link } from "react-router-dom";
import { LoadError } from "@/components/LoadError";
import { PageHead } from "@/components/PageHead";
import { BARS_KEY, Price } from "@/components/Price";
import { ShowName } from "@/components/ShowName";
import { SignInPrompt } from "@/components/SignInPrompt";
import { Skeleton } from "@/components/Skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useShows } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { addDaysISO } from "@/lib/dates";
import { dayLabel, timesLabel } from "@/lib/eventFormat";
import { countHumanAction, showAnalytics } from "@/lib/humanVisits";
import { bestOfEachNight, placeOf, styleLabel } from "@/lib/shows";
import { showPath } from "@/lib/utils";

export default function WorthPage() {
  const { tonight } = useSite();
  const last = addDaysISO(tonight, 6);
  const { shows, isLoading, isLimited, loadFailed, retry } = useShows(tonight, last);
  const best = useMemo(
    () => bestOfEachNight(shows, Array.from({ length: 7 }, (_, i) => addDaysISO(tonight, i))),
    [shows, tonight],
  );
  usePageTitle("Worth going out for this week");

  return (
    <>
      <PageHead
        title="Worth going out for"
        lead={["One a night, picked automatically.", "Free shows and music rooms come first.", BARS_KEY]}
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
                <Link to={showPath(e)} state={{ fromResults: true }} onClick={() => countHumanAction("open_show", showAnalytics(e))} className="group grid gap-1 md:grid-cols-[1fr_auto] md:gap-5">
                  <span className="[overflow-wrap:anywhere]">
                    <ShowName show={e} className="text-[22px] md:text-[28px]" />
                    <span className="mt-0.5 block">
                      {styleLabel(e)} at {e.venues.name}, {placeOf(e)}.{time && ` Starts at ${time}.`}
                    </span>
                  </span>
                  <Price show={e} className="font-bold" />
                </Link>
              </li>
            );
          })}
          {isLimited && (
            <li className="border-t pt-7">
              <SignInPrompt title="See a pick for every night" />
            </li>
          )}
        </ul>
      )}
    </>
  );
}
