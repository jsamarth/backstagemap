import { Link } from "react-router-dom";
import { OtherDates } from "@/components/OtherDates";
import { Price } from "@/components/Price";
import { ShowName } from "@/components/ShowName";
import { VenueLink } from "@/components/VenueLink";
import type { EventDate } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { dayLabel, timesLabel } from "@/lib/eventFormat";
import { countHumanAction } from "@/lib/humanVisits";
import { genreLabel, placeOf } from "@/lib/shows";
import { cn, showPath } from "@/lib/utils";
import type { EventWithVenue } from "@/types";

interface ShowRowProps {
  show: EventWithVenue;
  /** Puts the day before the time, for lists that cover more than one night. */
  dated?: boolean;
  /** One column at every width, for the map's side list. */
  narrow?: boolean;
  /** Leaves out the venue, for lists that already name it. */
  hideVenue?: boolean;
  /** Every coming date of a show that repeats, for lists that name it once. */
  dates?: EventDate[];
}

export function ShowRow({ show, dated, narrow, hideVenue, dates = [] }: ShowRowProps) {
  const { isSaved, toggleSaved, tonight } = useSite();
  const saved = isSaved(show.id);
  const genre = genreLabel(show);
  const time = timesLabel(show) ?? "Time not listed";
  const when = dated ? `${show.date === tonight ? "Tonight" : dayLabel(show.date)}, ${time}` : time;

  return (
    <li className={cn("flex items-start gap-2.5 border-t", !narrow && "md:gap-4", !narrow && dates.length < 2 && "md:items-center")}>
      <div className="min-w-0 flex-1">
        <div
          className={cn(
            "relative grid gap-[3px] py-3.5",
            !narrow && "md:grid-cols-[210px_1fr_auto] md:items-baseline md:gap-x-5 md:py-4",
          )}
        >
          <span className={cn("text-xl font-extrabold stretch-tight", !narrow && "md:text-[24px]", "leading-none")}>{when}</span>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {/* The whole row opens the show, except the venue's name. */}
            <Link to={showPath(show)} onClick={() => countHumanAction("open_show")} className="group after:absolute after:inset-0">
              <ShowName show={show} className={cn("text-xl", !narrow && "md:text-[21px]")} />
            </Link>
            {!hideVenue && (
              <span className="mt-0.5 block">
                {genre && <b>{genre} · </b>}
                <VenueLink venue={show.venues} />, {placeOf(show)}
              </span>
            )}
            {hideVenue && genre && <b className="mt-0.5 block">{genre}</b>}
          </span>
          <Price show={show} className="font-bold" />
        </div>
        <OtherDates dates={dates} except={show.id} className={cn("-mt-2.5 pb-1", !narrow && "md:-mt-4 md:pl-[230px]")} />
      </div>
      <button
        type="button"
        aria-pressed={saved}
        aria-label={`${saved ? "Saved" : "Save"}: ${show.event_name}`}
        onClick={() => toggleSaved(show)}
        className={cn(
          "mt-3.5 min-h-11 flex-none border-[1.5px] border-foreground px-3 font-bold",
          !narrow && "md:px-4", !narrow && dates.length < 2 && "md:mt-0",
          saved && "bg-foreground text-background",
        )}
      >
        {saved ? "Saved" : "Save"}
      </button>
    </li>
  );
}
