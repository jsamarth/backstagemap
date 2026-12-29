import { Link } from "react-router-dom";
import { GenreSwatch } from "@/components/GenreSwatch";
import { Price } from "@/components/Price";
import { ShowName } from "@/components/ShowName";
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
  /** Puts the genre's color beside its name. */
  colored?: boolean;
}

export function ShowRow({ show, dated, narrow, hideVenue, colored }: ShowRowProps) {
  const { isSaved, toggleSaved, tonight } = useSite();
  const saved = isSaved(show.id);
  const genre = genreLabel(show);
  const swatch = colored && <GenreSwatch show={show} className="mr-1.5" />;
  const time = timesLabel(show) ?? "Time not listed";
  const when = dated ? `${show.date === tonight ? "Tonight" : dayLabel(show.date)}, ${time}` : time;

  return (
    <li className={cn("flex items-start gap-2.5 border-t", !narrow && "md:items-center md:gap-4")}>
      <Link
        to={showPath(show)}
        onClick={() => countHumanAction("open_show")}
        className={cn(
          "group grid min-w-0 flex-1 gap-[3px] py-3.5",
          !narrow && "md:grid-cols-[210px_1fr_auto] md:items-baseline md:gap-x-5 md:py-4",
        )}
      >
        <span className={cn("text-xl font-extrabold stretch-tight", !narrow && "md:text-[24px]", "leading-none")}>{when}</span>
        <span className="min-w-0 [overflow-wrap:anywhere]">
          <ShowName show={show} className={cn("text-xl", !narrow && "md:text-[21px]")} />
          {!hideVenue && (
            <span className="mt-0.5 block">
              {genre && <b>{swatch}{genre} · </b>}
              {show.venues.name}, {placeOf(show)}
            </span>
          )}
          {hideVenue && genre && <b className="mt-0.5 block">{swatch}{genre}</b>}
        </span>
        <Price show={show} className="font-bold" />
      </Link>
      <button
        type="button"
        aria-pressed={saved}
        aria-label={`${saved ? "Saved" : "Save"}: ${show.event_name}`}
        onClick={() => toggleSaved(show)}
        className={cn(
          "mt-3.5 min-h-11 flex-none border-[1.5px] border-foreground px-3 font-bold",
          !narrow && "md:mt-0 md:px-4",
          saved && "bg-foreground text-background",
        )}
      >
        {saved ? "Saved" : "Save"}
      </button>
    </li>
  );
}
