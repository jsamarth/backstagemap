import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useSite } from "@/hooks/useSite";
import { longDay } from "@/lib/eventFormat";
import { countSight, dayAnalytics, filterAnalytics } from "@/lib/humanVisits";
import { filterCount, NO_FILTERS } from "@/lib/shows";
import { button, H2 } from "@/lib/ui";

/** For a night, or all of `nights`, with no shows at all, or none that fit the filters. */
export function NoMatches({ nights }: { nights?: "week" | "weekend" }) {
  const { date, filters, setFilters, time, setTime } = useSite();
  // The time of day is only for one night's lists.
  const filtered = filterCount(filters) > 0 || (!nights && time !== null);
  const when = nights ? `this ${nights}` : `on ${longDay(date)}`;
  useEffect(() => countSight(filtered ? "no_matches" : "no_shows", { ...(nights ? {} : dayAnalytics(date)), ...filterAnalytics(filters), result_count: 0 }), [filtered, nights, date, filters]);
  return (
    <div className="grid max-w-[700px] gap-[18px] px-4 pb-16 pt-8 md:px-7 md:pb-20 md:pt-12">
      <h2 className={H2}>{filtered ? "Nothing matches all of that" : "Nothing listed yet"}</h2>
      <p className="text-lg">
        {filtered
          ? `No show ${when} fits every filter you picked. Loosen one${nights ? "" : ", or try another night"}.`
          : `We have no shows ${nights ? when : `for ${longDay(date)}`}. Venues often post theirs closer to the day.`}
      </p>
      <div className="flex flex-wrap gap-2">
        {filtered && (
          <button
            type="button"
            onClick={() => {
              setFilters(NO_FILTERS);
              setTime(null);
            }}
            className={button("solid")}
          >
            Clear filters
          </button>
        )}
        {nights !== "week" && (
          <Link to="/week" className={button()}>
            See the whole week
          </Link>
        )}
      </div>
    </div>
  );
}
