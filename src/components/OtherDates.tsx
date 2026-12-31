import { Link } from "react-router-dom";
import { repeatsInWords } from "@api/_lib/eventDates";
import type { EventDate } from "@/hooks/useShows";
import { dayLabel } from "@/lib/eventFormat";
import { countHumanAction, dayAnalytics } from "@/lib/humanVisits";
import { LINK } from "@/lib/ui";
import { cn, showPath } from "@/lib/utils";

/** The dates of an event that repeats, in a few words that open to a link for each date. `except` is the date already shown. */
export function OtherDates({ dates, except, className }: { dates: EventDate[]; except: string; className?: string }) {
  const others = dates.filter((e) => e.id !== except);
  if (!others.length) return null;
  return (
    <details className={className}>
      <summary className="min-h-11 cursor-pointer content-center underline underline-offset-[3px]">
        {repeatsInWords(dates.map((e) => e.date)) || "Another set that day"}
      </summary>
      <ul className="flex flex-wrap gap-x-4 pb-2">
        {others.map((e) => (
          <li key={e.id}>
            <Link to={showPath(e)} onClick={() => countHumanAction("open_show", { event_id: e.id, ...dayAnalytics(e.date) })} className={cn(LINK, "inline-flex min-h-11 items-center")}>
              {dayLabel(e.date)}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
