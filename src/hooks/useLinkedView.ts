import { useState } from "react";
import { useShows } from "@/hooks/useShows";
import { addDaysISO, nycTonight } from "@/lib/dates";
import { matches, NO_FILTERS } from "@/lib/shows";
import { readSiteLink } from "@/lib/siteLinks";

/** How far ahead to look when the night a link asks for has nothing that fits. */
const DAYS_AHEAD = 14;

/**
 * The night and filters the address asked for, until `leave` is called. A link never opens on an
 * empty list: it moves to the next night with a match, or drops the filters when there is none.
 */
export function useLinkedView() {
  const [link, setLink] = useState(() => readSiteLink(window.location.search));
  const tonight = nycTonight();
  const asked = link?.night && link.night > tonight ? link.night : tonight;
  const fits = (e: Parameters<typeof matches>[0]) => !!link && matches(e, link.filters);

  const first = useShows(asked, asked, !!link, { filters: link?.filters });
  const isEmpty = !!link && !first.isLoading && !first.loadFailed && !first.isLocked && !first.shows.some(fits);
  const later = useShows(addDaysISO(asked, 1), addDaysISO(asked, DAYS_AHEAD), isEmpty, { filters: link?.filters });
  const isLooking = isEmpty && later.isLoading;
  const next = isEmpty ? later.shows.find(fits)?.date : undefined;
  // Do not silently discard an area from a future link merely because the preview is bounded.
  const nothingFits = isEmpty && !isLooking && !later.loadFailed && !next && !first.isLimited && !later.isLimited;

  return {
    view: link && { night: next ?? asked, filters: nothingFits ? NO_FILTERS : link.filters },
    isLooking,
    /** Why the page doesn't show quite what the link asked for. */
    note: next
      ? `None ${asked === tonight ? "tonight" : "that night"}. This is the next night.`
      : nothingFits
        ? later.isLimited
          ? "None tonight, so here's everything on."
          : "None listed soon, so here's everything."
        : null,
    leave: () => setLink(null),
  };
}
