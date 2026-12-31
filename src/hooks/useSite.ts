import { createContext, useContext } from "react";
import type { useBookmarks } from "@/hooks/useBookmarks";
import type { useOpened } from "@/hooks/useOpened";
import type { Filters, TimeOfDay } from "@/lib/shows";
import type { Coordinates } from "@/lib/distances";
import type { SortKey } from "@/lib/sorting";
import type { EventWithVenue } from "@/types";

export type Sheet =
  | { name: "filters" }
  | { name: "date" }
  /** Signing in, or the account of someone who has. */
  | { name: "account" }
  | { name: "share"; show: EventWithVenue }
  /** Asks to correct or remove a listing. `about` is the show or venue, or "" when not known yet. */
  | { name: "listing"; about: string };

/** What every page shares, so a night or a filter picked on the map still holds on the list. */
export interface Site extends ReturnType<typeof useBookmarks>, ReturnType<typeof useOpened> {
  /** The current night out. It lasts until 3 AM. */
  tonight: string;
  /** The night being looked at. */
  date: string;
  setDate: (date: string) => void;
  /** Still finding the first night that fits the link the visitor came by. */
  isLooking: boolean;
  /** Why the page doesn't show quite what that link asked for, or null. */
  linkNote: string | null;
  filters: Filters;
  setFilters: (filters: Filters) => void;
  /** Part of the night the map shows, or null for all of it. */
  time: TimeOfDay | null;
  setTime: (time: TimeOfDay | null) => void;
  /** The order of every list, or null for each page's own. */
  sort: SortKey | null;
  setSort: (sort: SortKey | null) => void;
  /** Where the visitor is, once they asked for shows near them. Never saved or sent. */
  position: Coordinates | null;
  setPosition: (position: Coordinates) => void;
  sheet: Sheet | null;
  openSheet: (sheet: Sheet) => void;
  closeSheet: () => void;
}

export const SiteContext = createContext<Site | null>(null);

export function useSite(): Site {
  const site = useContext(SiteContext);
  if (!site) throw new Error("useSite needs a SiteProvider above it");
  return site;
}
