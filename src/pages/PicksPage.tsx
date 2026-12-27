import { useMemo } from "react";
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
import { addDaysISO } from "@/lib/dates";
import { sortEvents } from "@/lib/eventFormat";
import { picksFor, seedFrom } from "@/lib/shows";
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

  return (
    <>
      <PageHead title="Picks for you" lead={["Based on shows you saved or opened.", account ? "What you opened stays on this device." : "That history stays on this device."]} />
      <div className="max-w-[1240px] px-4 pb-9 md:px-7 md:pb-12">
        {loadFailed ? (
          <div className="-mx-4 md:-mx-7">
            <LoadError onRetry={retry} />
          </div>
        ) : isLoading && hasHistory ? (
          <Skeleton />
        ) : (
          groups.map(({ seed, shows }) => (
            <section key={seed.id} className="pb-[34px]">
              <h2 className="pb-4 text-[26px] font-extrabold leading-none stretch-tight md:text-[34px]">
                Because you {seed.how} {seed.name}
              </h2>
              <ul>
                {sortEvents(shows).map((e) => (
                  <ShowRow key={e.id} show={e} dated />
                ))}
              </ul>
            </section>
          ))
        )}
        {!isLoading && !loadFailed && groups.length === 0 && (
          <p className="max-w-[700px] pb-7 text-lg">
            {hasHistory
              ? isLimited
                ? "Nothing tonight is close enough to what you saved or opened."
                : "Nothing this week is close enough to what you saved or opened. Until something is, this week's list is a good start."
              : "Save a show or two and picks appear here. Until then, this week's list is a good start."}
          </p>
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
