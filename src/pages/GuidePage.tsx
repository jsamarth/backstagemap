import { useMemo } from "react";
import { Link, useLocation } from "react-router-dom";
import { LoadError } from "@/components/LoadError";
import { PageHead } from "@/components/PageHead";
import { BARS_KEY } from "@/components/Price";
import { ShowRow } from "@/components/ShowRow";
import { SignInPrompt } from "@/components/SignInPrompt";
import { Skeleton } from "@/components/Skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useShows } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { addDaysISO } from "@/lib/dates";
import { formatTime, longDay, monthDay } from "@/lib/eventFormat";
import { GUIDES } from "@/lib/shows";
import { H2, option } from "@/lib/ui";

export default function GuidePage() {
  const { pathname } = useLocation();
  const guide = GUIDES.find((g) => g.path === pathname) ?? GUIDES[0];
  const { tonight } = useSite();
  const last = guide.when === "week" ? addDaysISO(tonight, 6) : tonight;
  const { shows, isLoading, isLimited, loadFailed, retry } = useShows(tonight, last, true,
    guide.when === "week" ? { filters: { styles: ["jam"], prices: [], areas: [] } } : {});
  const list = useMemo(() => shows.filter(guide.matches), [shows, guide]);
  usePageTitle(guide.title);

  const first = formatTime(list[0]?.time_start ?? null);
  const lead = isLoading
    ? ["Loading."]
    : loadFailed
      ? undefined
      : list.length === 0
        ? [`Nothing listed ${guide.when === "week" ? (isLimited ? "in this preview" : "this week") : "tonight"}.`, !isLimited && "Venues often post theirs late."]
        : guide.when === "week" && !isLimited
          ? [`${list.length} listed, ${monthDay(tonight)} to ${monthDay(last)}.`, BARS_KEY]
          : guide.when === "week"
            ? [`${list.length} in this preview. Sign in for the full calendar.`, BARS_KEY]
            : [`${list.length} listed on ${longDay(tonight)}.`, first && `The first starts at ${first}.`, BARS_KEY];

  return (
    <>
      <PageHead title={guide.title} lead={lead} />
      {loadFailed ? (
        <LoadError onRetry={retry} />
      ) : (
        <section aria-label="Shows" className="max-w-[1240px] px-4 pb-9 md:px-7 md:pb-12">
          {isLoading && <Skeleton shows={6} />}
          <ul>
            {list.map((e) => (
              <ShowRow key={e.id} show={e} dated={guide.when === "week"} />
            ))}
          </ul>
          {isLimited && (
            <div className="pt-7">
              <SignInPrompt title="See the rest of the week" />
            </div>
          )}
          <h2 className={`${H2} pb-4 pt-9`}>More like this</h2>
          <div className="flex flex-wrap gap-1.5">
            {GUIDES.map((g) => (
              <Link
                key={g.path}
                to={g.path}
                aria-current={g === guide ? "page" : undefined}
                className={`${option(g === guide)} inline-flex items-center`}
              >
                {g.title}
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
