import { useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { LoadError } from "@/components/LoadError";
import { PageHead } from "@/components/PageHead";
import { ShowRow } from "@/components/ShowRow";
import { SignInPrompt } from "@/components/SignInPrompt";
import { Skeleton } from "@/components/Skeleton";
import { useAccount } from "@/hooks/useAccount";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useShows } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { countSight } from "@/lib/humanVisits";
import { addDaysISO } from "@/lib/dates";
import { featureShows, isAnotherDate, picksFor, seedFrom } from "@/lib/shows";
import { button } from "@/lib/ui";

export default function PicksPage() {
  const account = useAccount();
  const { saved, opened, forgetOpened, tonight } = useSite();
  const { shows, isLoading, isLimited, loadFailed, retry } = useShows(tonight, addDaysISO(tonight, 6));
  usePageTitle("Picks for you");

  const groups = useMemo(() => {
    const savedSeeds = [...saved].reverse().map((e) => seedFrom(e, "saved"));
    const savedIds = new Set(saved.map((e) => e.id));
    return picksFor([...savedSeeds, ...opened.filter((s) => !savedIds.has(s.id))], shows);
  }, [saved, opened, shows]);
  const hasHistory = saved.length + opened.length > 0;
  const discover = useMemo(() => featureShows(shows.filter((e) => e.date === tonight), 4), [shows, tonight]);
  const pickCount = groups.length ? groups.reduce((sum, group) => sum + group.shows.length, 0) : discover.length;
  useEffect(() => {
    if (!isLoading && !loadFailed) countSight("picks_impression", { result_count: pickCount });
  }, [isLoading, loadFailed, pickCount]);

  return (
    <>
      <PageHead title="Picks for you" lead={["Based on shows you saved or opened.", account ? "What you opened stays on this device." : "That history stays on this device."]} />
      <div className="max-w-[1240px] px-4 pb-9 md:px-7 md:pb-12">
        {loadFailed ? (
          <div className="-mx-4 md:-mx-7">
            <LoadError onRetry={retry} />
          </div>
        ) : isLoading ? (
          <Skeleton />
        ) : (
          groups.map(({ seed, shows }) => (
            <section key={seed.id} className="mb-8 border-t border-soft pt-5">
              <h2 className="pb-3 text-[24px] font-extrabold leading-none stretch-tight md:text-[32px]">
                Because you {seed.how} {seed.name}
              </h2>
              <ul>
                {shows.map((e) => (
                  <ShowRow key={e.id} show={e} dated contextLabel={isAnotherDate(e, seed) ? "Another date of this show" : "New discovery"} />
                ))}
              </ul>
            </section>
          ))
        )}
        {!isLoading && !loadFailed && groups.length === 0 && (
          <section className="mb-7 border border-soft bg-muted/60 p-4 md:p-6">
            <h2 className="mb-2 text-2xl font-extrabold stretch-tight md:text-3xl">{discover.length ? "Start here tonight" : "Find your next favorite"}</h2>
            <p className="mb-4 max-w-[700px] text-sm leading-relaxed text-muted-foreground md:text-base">
              {hasHistory
                ? isLimited
                  ? "Nothing in this preview is close enough to what you saved or opened. Explore a few other options."
                  : "Nothing this week is close enough to what you saved or opened. Try some fresh ideas."
                : "A few shows with useful details. Save a show or two to get recommendations based on the music and neighborhoods you like."}
            </p>
            {discover.length > 0 ? (
              <ul>{discover.map((e) => <ShowRow key={e.id} show={e} dated />)}</ul>
            ) : <Link to="/week" className={button("solid")}>Explore the week</Link>}
          </section>
        )}
        {isLimited && hasHistory && (
          <div className="pb-9">
            <SignInPrompt title="Get picks from the whole week" />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Link to="/worth-going-out" className={button("solid")}>
            Worth going out for this week
          </Link>
          {opened.length > 0 && (
            <button type="button" onClick={forgetOpened} className={button()}>
              Forget what I opened
            </button>
          )}
        </div>
      </div>
    </>
  );
}
