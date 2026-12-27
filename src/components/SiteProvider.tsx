import { useMemo, useState, type ReactNode } from "react";
import { useBookmarks } from "@/hooks/useBookmarks";
import { useLinkedView } from "@/hooks/useLinkedView";
import { useOpened } from "@/hooks/useOpened";
import { SiteContext, type Sheet, type Site } from "@/hooks/useSite";
import { nycTonight } from "@/lib/dates";
import { cameBackWith } from "@/lib/account";
import { countHumanAction, type VisitorAction } from "@/lib/humanVisits";
import { NO_FILTERS, type Filters, type TimeOfDay } from "@/lib/shows";

export function SiteProvider({ children }: { children: ReactNode }) {
  const tonight = nycTonight();
  const bookmarks = useBookmarks();
  const opened = useOpened();
  const [picked, setPicked] = useState(cameBackWith?.date ?? tonight);
  const [pickedFilters, setFilters] = useState<Filters>(cameBackWith?.filters ?? NO_FILTERS);
  const [time, setTime] = useState<TimeOfDay | null>(null);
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
      <T,>(action: VisitorAction, set: (value: T) => void) =>
      (value: T) => {
        countHumanAction(action);
        keepView();
        set(value);
      };
    return {
      ...bookmarks,
      ...opened,
      toggleSaved: (show) => {
        if (!bookmarks.isSaved(show.id)) countHumanAction("save_show");
        return bookmarks.toggleSaved(show);
      },
      tonight,
      date,
      isLooking,
      linkNote: note,
      setDate: counted("change_date", setPicked),
      filters,
      setFilters: (next) => {
        countHumanAction(next.areas === filters.areas ? "change_filters" : "pick_area");
        keepView();
        setFilters(next);
      },
      time,
      setTime: counted("change_time", setTime),
      sheet,
      openSheet: setSheet,
      closeSheet: () => setSheet(null),
    };
    // The two hooks return a new object each render; their contents only change with these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookmarks.saved, bookmarks.toggleSaved, bookmarks.isLoadingSaved, bookmarks.savedFailed, opened.opened, tonight, date, filters, time, sheet, !view, isLooking, note]);

  return <SiteContext.Provider value={site}>{children}</SiteContext.Provider>;
}
