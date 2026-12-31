// The order of a list of shows, as chosen under "Sort by".

import { isActuallyFree } from "@api/_lib/listingFacts";
import { sortName } from "@api/_lib/venueList";
import { distanceMiles, type Coordinates } from "@/lib/distances";
import { byStart } from "@/lib/eventFormat";
import type { EventWithVenue } from "@/types";

export type SortKey = "time" | "distance" | "price" | "name";

/** What someone pays at least, with any minimum they must spend inside. Null when the venue states neither. */
export function costOf(e: Pick<EventWithVenue, "price_type" | "price_amount" | "minimum_spend_amount">): number | null {
  const entry = e.price_type === "free" ? 0 : e.price_amount;
  if (entry == null && e.minimum_spend_amount == null) return null;
  return (entry ?? 0) + (e.minimum_spend_amount ?? 0);
}

const lastWhenNull = (a: number | null, b: number | null) => (a === null || b === null ? Number(a === null) - Number(b === null) : a - b);

/** Compares two shows. Those that tie come in order of date and start time. */
export function inOrder(sort: SortKey, position: Coordinates | null) {
  const miles = (e: EventWithVenue) => {
    const d = position ? distanceMiles(position, e.venues) : NaN;
    return Number.isFinite(d) ? d : null;
  };
  const first: Record<SortKey, (a: EventWithVenue, b: EventWithVenue) => number> = {
    time: () => 0,
    distance: (a, b) => lastWhenNull(miles(a), miles(b)),
    // Free entry with a purchase minimum of unknown size comes after what is really free.
    price: (a, b) => lastWhenNull(costOf(a), costOf(b)) || Number(isActuallyFree(b)) - Number(isActuallyFree(a)),
    name: (a, b) => sortName(a.event_name).localeCompare(sortName(b.event_name), "en", { numeric: true }),
  };
  return (a: EventWithVenue, b: EventWithVenue) => first[sort](a, b) || byStart(a, b);
}

export const sortShows = (shows: EventWithVenue[], sort: SortKey, position: Coordinates | null) =>
  [...shows].sort(inOrder(sort, position));
