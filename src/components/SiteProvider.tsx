import { useMemo, useState, type ReactNode } from "react";
import { useBookmarks } from "@/hooks/useBookmarks";
import { useLinkedView } from "@/hooks/useLinkedView";
import { useOpened } from "@/hooks/useOpened";
import { SiteContext, type Sheet, type Site } from "@/hooks/useSite";
import { nycTonight } from "@/lib/dates";
import { cameBackWith } from "@/lib/account";
import type { Coordinates } from "@/lib/distances";
import { countHumanAction, dayAnalytics, filterAnalytics, type AnalyticsDetails, type VisitorAction } from "@/lib/humanVisits";
import { NO_FILTERS, type Filters, type TimeOfDay } from "@/lib/shows";
import type { SortKey } from "@/lib/sorting";

export function SiteProvider({ children }: { children: ReactNode }) {
  const tonight = nycTonight();
  const bookmarks = useBookmarks();
  const opened = useOpened();
  const [picked, setPicked] = useState(cameBackWith?.date ?? tonight);
  const [pickedFilters, setFilters] = useState<Filters>(cameBackWith?.filters ?? NO_FILTERS);
  const [time, setTime] = useState<TimeOfDay | null>(cameBackWith?.time ?? null);
  const [sort, setSort] = useState<SortKey | null>(cameBackWith?.sort ?? null);
  const [position, setPosition] = useState<Coordinates | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const { view, isLooking, note, leave } = useLinkedView();
  const filters = view?.filters ?? pickedFilters;
  // A tab left open overnight moves on to the new night.
  const date = view?.night ?? (picked < tonight ? tonight : picked);

  const site = useMemo<Site>(() => {
    // The first choice a visitor makes builds on what the link opened with.
    const keepView = () => {
      if (!view) return;
      setPicked(date);
      setFilters(filters);
      leave();
    };
    const counted =
      <T,>(action: VisitorAction, set: (value: T) => void, details: (value: T) => AnalyticsDetails) =>
      (value: T) => {
        countHumanAction(action, details(value));
        keepView();
        set(value);
      };
    return {
      ...bookmarks,
      ...opened,
      tonight,
      date,
      isLooking,
      linkNote: note,
      setDate: counted<string>("change_date", setPicked, (next) => ({ ...dayAnalytics(next), ...filterAnalytics(filters) })),
      filters,
      setFilters: (next) => {
        countHumanAction(next.areas === filters.areas ? "change_filters" : "pick_area", { ...dayAnalytics(date), ...filterAnalytics(next) });
        keepView();
        setFilters(next);
      },
      time,
      setTime: counted<TimeOfDay | null>("change_time", setTime, () => ({ ...dayAnalytics(date), ...filterAnalytics(filters), filter_category: "time" })),
      sort,
      setSort,
      position,
      setPosition,
      sheet,
      openSheet: setSheet,
      closeSheet: () => setSheet(null),
    };
    // The two hooks return a new object each render; their contents only change with these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookmarks.saved, bookmarks.toggleSaved, bookmarks.isLoadingSaved, bookmarks.savedFailed, opened.opened, tonight, date, filters, time, sort, position, sheet, !view, isLooking, note]);

  return <SiteContext.Provider value={site}>{children}</SiteContext.Provider>;
}
