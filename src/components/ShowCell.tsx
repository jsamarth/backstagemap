import { Link } from "react-router-dom";
import { Price } from "@/components/Price";
import { ShowName } from "@/components/ShowName";
import { VenueLink } from "@/components/VenueLink";
import { timesLabel } from "@/lib/eventFormat";
import { countHumanAction } from "@/lib/humanVisits";
import { genreLabel, placeOf } from "@/lib/shows";
import { showPath } from "@/lib/utils";
import type { EventWithVenue } from "@/types";

/** A show inside a column of the hour or week view. */
export function ShowCell({ show }: { show: EventWithVenue }) {
  const genre = genreLabel(show);
  return (
    <li className="border-t max-md:first:border-t-0">
      <div className="relative py-[13px] text-[15px] leading-[1.35] [overflow-wrap:anywhere] md:pb-3 md:pt-[11px] md:text-sm">
        {show.time_start && <span className="mb-0.5 block font-bold">{timesLabel(show)}</span>}
        {/* The whole cell opens the show, except the venue's name. */}
        <Link to={showPath(show)} onClick={() => countHumanAction("open_show")} className="group after:absolute after:inset-0">
          <ShowName show={show} className="text-xl md:text-[17px]" />
        </Link>
        <span className="block">
          {genre && <b>{genre} · </b>}
          <VenueLink venue={show.venues} />
        </span>
        <span className="block">
          {placeOf(show)} · <Price show={show} />
        </span>
      </div>
    </li>
  );
}
