import { useMemo } from "react";
import { Link, useLocation } from "react-router-dom";
import { LoadError } from "@/components/LoadError";
import { PageHead } from "@/components/PageHead";
import { ShowRow } from "@/components/ShowRow";
import { Skeleton } from "@/components/Skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useShows } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { addDaysISO } from "@/lib/dates";
import { formatTime, longDay } from "@/lib/eventFormat";
import { GUIDES } from "@/lib/shows";
import { H2, option } from "@/lib/ui";

export default function GuidePage() {
  const { pathname } = useLocation();
  const guide = GUIDES.find((g) => g.path === pathname) ?? GUIDES[0];
  const { tonight } = useSite();
  const last = guide.when === "week" ? addDaysISO(tonight, 6) : tonight;
  const { shows, isLoading, loadFailed, retry } = useShows(tonight, last);
  const list = useMemo(() => shows.filter(guide.matches), [shows, guide]);
  usePageTitle(guide.title);

  const free = list.filter((e) => e.price_type === "free").length;
  const first = formatTime(list[0]?.time_start ?? null);
  const lead = isLoading
    ? "Loading."
    : loadFailed
      ? null
      : list.length === 0
        ? `Nothing listed ${guide.when === "week" ? "this week" : "tonight"}. Venues often post theirs closer to the day.`
        : guide.when === "week"
          ? `${list.length} ${guide.noun} from ${longDay(tonight)} to ${longDay(last)}, ${free} of them free.`
          : `${list.length} ${guide.noun} on ${longDay(tonight)}.${first ? ` The first starts at ${first}.` : ""}`;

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
