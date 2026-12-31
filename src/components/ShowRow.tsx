import { Bookmark } from "lucide-react";
import { Link } from "react-router-dom";
import { OtherDates } from "@/components/OtherDates";
import { Price } from "@/components/Price";
import { ShowName } from "@/components/ShowName";
import { ShowKind } from "@/components/ShowKind";
import { VenueLink } from "@/components/VenueLink";
import type { EventDate } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { dayLabel, timesLabel } from "@/lib/eventFormat";
import { SIGN_IN_ON } from "@/lib/account";
import { useAccount } from "@/hooks/useAccount";
import { countHumanAction, showAnalytics } from "@/lib/humanVisits";
import { placeOf } from "@/lib/shows";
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
  /** Only shown when the visitor explicitly asked for results near their location. */
  miles?: number;
  contextLabel?: string;
}

export function ShowRow({ show, dated, narrow, hideVenue, dates = [], miles, contextLabel }: ShowRowProps) {
  const { isSaved, toggleSaved, tonight } = useSite();
  const saved = isSaved(show.id);
  const account = useAccount();
  const time = timesLabel(show) ?? "Time not listed";
  const when = dated ? `${show.date === tonight ? "Tonight" : dayLabel(show.date)}, ${time}` : time;

  return (
    <li className={cn("flex items-start gap-2.5 border-t border-soft px-1 transition-colors hover:bg-muted/50", !narrow && "md:gap-4 md:px-3", !narrow && dates.length < 2 && "md:items-center")}>
      <div className="min-w-0 flex-1">
        <div
          className={cn(
            "relative grid gap-1.5 py-4",
            !narrow && "md:grid-cols-[165px_1fr_auto] md:items-baseline md:gap-x-5 md:py-5",
          )}
        >
          <span className="text-sm font-semibold tracking-tight text-muted-foreground">{when}</span>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {/* The whole row opens the show, except the venue's name. */}
            <Link to={showPath(show)} state={{ fromResults: true }} onClick={() => {
              countHumanAction("open_show", showAnalytics(show));
              if (SIGN_IN_ON && account === null && show.date > tonight) countHumanAction("preview_interaction", { ...showAnalytics(show), action_type: "open_show" });
            }} className="group after:absolute after:inset-0">
              <ShowName show={show} className={cn("text-xl", !narrow && "md:text-[24px]")} />
            </Link>
            {contextLabel && <span className="mt-1 block text-xs font-bold text-muted-foreground">{contextLabel}</span>}
            <span className="mt-1 block"><ShowKind show={show} /></span>
            {!hideVenue && (
              <span className="mt-0.5 block text-[14px] leading-snug text-muted-foreground">
                <VenueLink venue={show.venues} />, {placeOf(show)}
                {miles !== undefined && Number.isFinite(miles) && <> · {miles < .1 ? "<0.1" : miles.toFixed(1)} mi away</>}
              </span>
            )}
          </span>
          <Price show={show} className="text-sm font-semibold" />
        </div>
        <OtherDates dates={dates} except={show.id} className={cn("-mt-2.5 pb-1", !narrow && "md:-mt-4 md:pl-[185px]")} />
      </div>
      <button
        type="button"
        aria-pressed={saved}
        aria-label={`${saved ? "Saved" : "Save"}: ${show.event_name}`}
        onClick={() => toggleSaved(show)}
        className={cn(
          "mt-4 inline-flex min-h-11 min-w-11 flex-none items-center justify-center gap-1.5 border border-soft bg-background px-2.5 text-sm font-semibold hover:border-foreground",
          !narrow && "md:px-4", !narrow && dates.length < 2 && "md:mt-0",
          saved && "bg-foreground text-background",
        )}
      >
        <Bookmark aria-hidden className={cn("size-4", saved && "fill-current")} />
        {saved ? "Saved" : "Save"}
      </button>
    </li>
  );
}
