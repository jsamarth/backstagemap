import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useSite } from "@/hooks/useSite";
import { longDay } from "@/lib/eventFormat";
import { countSight, dayAnalytics, filterAnalytics } from "@/lib/humanVisits";
import { filterCount, NO_FILTERS } from "@/lib/shows";
import { button, H2 } from "@/lib/ui";

/** For a night with no shows at all, or none that fit the filters. */
export function NoMatches() {
  const { date, filters, setFilters, time, setTime } = useSite();
  const filtered = filterCount(filters) > 0 || time !== null;
  useEffect(() => countSight(filtered ? "no_matches" : "no_shows", { ...dayAnalytics(date), ...filterAnalytics(filters), result_count: 0 }), [filtered, date, filters]);
  return (
    <div className="grid max-w-[700px] gap-[18px] px-4 pb-16 pt-8 md:px-7 md:pb-20 md:pt-12">
      <h2 className={H2}>{filtered ? "Nothing matches all of that" : "Nothing listed yet"}</h2>
      <p className="text-lg">
        {filtered
          ? `No show on ${longDay(date)} fits every filter you picked. Loosen one, or try another night.`
          : `We have no shows for ${longDay(date)}. Venues often post theirs closer to the day.`}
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
        <Link to="/week" className={button()}>
          See the whole week
        </Link>
      </div>
    </div>
  );
}
