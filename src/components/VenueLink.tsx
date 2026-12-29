import { Link } from "react-router-dom";
import { countHumanAction } from "@/lib/humanVisits";
import { venuePath } from "@/lib/utils";

/** A venue's name inside a row that opens its show. It lies above the row's own link. */
export function VenueLink({ venue }: { venue: { id: string; name: string } }) {
  return (
    <Link
      to={venuePath(venue)}
      onClick={() => countHumanAction("open_venue", { venue_id: venue.id })}
      className="relative z-[1] underline decoration-muted-foreground/60 underline-offset-[3px] hover:decoration-current"
    >
      {venue.name}
    </Link>
  );
}
