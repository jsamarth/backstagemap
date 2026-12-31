import { Bookmark } from "lucide-react";
import { Link } from "react-router-dom";
import { Price } from "@/components/Price";
import { ShowName } from "@/components/ShowName";
import { ShowKind } from "@/components/ShowKind";
import { VenueLink } from "@/components/VenueLink";
import { useSite } from "@/hooks/useSite";
import { timesLabel } from "@/lib/eventFormat";
import { SIGN_IN_ON } from "@/lib/account";
import { useAccount } from "@/hooks/useAccount";
import { countHumanAction, showAnalytics } from "@/lib/humanVisits";
import { placeOf } from "@/lib/shows";
import { cn, showPath } from "@/lib/utils";
import type { EventWithVenue } from "@/types";

/** A show inside a column of the hour or week view. */
export function ShowCell({ show }: { show: EventWithVenue }) {
  const { tonight, isSaved, toggleSaved } = useSite();
  const saved = isSaved(show.id);
  const account = useAccount();
  return (
    <li className="border-t border-soft transition-colors hover:bg-muted/50 max-md:first:border-t-0">
      <div className="relative space-y-1 py-[13px] text-[14px] leading-[1.35] [overflow-wrap:anywhere] md:pb-3.5 md:pt-[13px] md:text-sm">
        {show.time_start && <span className="block text-[13px] font-semibold text-muted-foreground">{timesLabel(show)}</span>}
        {/* The whole cell opens the show, except the venue's name. */}
        <Link to={showPath(show)} state={{ fromResults: true }} onClick={() => {
              countHumanAction("open_show", showAnalytics(show));
              if (SIGN_IN_ON && account === null && show.date > tonight) countHumanAction("preview_interaction", { ...showAnalytics(show), action_type: "open_show" });
            }} className="group after:absolute after:inset-0">
          <ShowName show={show} className="text-xl md:text-[17px]" />
        </Link>
        <span className="block"><ShowKind show={show} /></span>
        <span className="block text-muted-foreground"><VenueLink venue={show.venues} /></span>
        <span className="block text-muted-foreground">{placeOf(show)}</span>
        <span className="flex items-center justify-between gap-2">
          <Price show={show} className="min-w-0 whitespace-normal font-semibold" />
          {/* As tall as a thumb needs, without making the row taller. It lies above the row's own link. */}
          <button
            type="button"
            aria-pressed={saved}
            aria-label={`${saved ? "Saved" : "Save"}: ${show.event_name}`}
            title={saved ? "Saved" : "Save"}
            onClick={() => toggleSaved(show)}
            className="relative z-[1] -my-3 -mr-3 grid size-11 flex-none place-items-center text-muted-foreground hover:text-foreground aria-pressed:text-foreground"
          >
            <Bookmark aria-hidden className={cn("size-5", saved && "fill-current")} />
          </button>
        </span>
      </div>
    </li>
  );
}
