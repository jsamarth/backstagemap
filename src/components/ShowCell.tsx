import { Link } from "react-router-dom";
import { Price } from "@/components/Price";
import { ShowName } from "@/components/ShowName";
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
      <Link to={showPath(show)} onClick={() => countHumanAction("open_show")} className="group block py-[13px] text-[15px] leading-[1.35] [overflow-wrap:anywhere] md:pb-3 md:pt-[11px] md:text-sm">
        {show.time_start && <span className="mb-0.5 block font-bold">{timesLabel(show)}</span>}
        <ShowName show={show} className="text-xl md:text-[17px]" />
        <span className="block">
          {genre && <b>{genre} · </b>}
          {show.venues.name}
        </span>
        <span className="block">
          {placeOf(show)} · <Price show={show} />
        </span>
      </Link>
    </li>
  );
}
