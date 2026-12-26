import { useMemo, useState, type ReactNode } from "react";
import { useBookmarks } from "@/hooks/useBookmarks";
import { useOpened } from "@/hooks/useOpened";
import { SiteContext, type Sheet, type Site } from "@/hooks/useSite";
import { nycTonight } from "@/lib/dates";
import { countHumanAction, type VisitorAction } from "@/lib/humanVisits";
import { NO_FILTERS, type Filters, type TimeOfDay } from "@/lib/shows";

export function SiteProvider({ children }: { children: ReactNode }) {
  const tonight = nycTonight();
  const bookmarks = useBookmarks();
  const opened = useOpened();
  const [picked, setPicked] = useState(tonight);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [time, setTime] = useState<TimeOfDay | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  // A tab left open overnight moves on to the new night.
  const date = picked < tonight ? tonight : picked;

  const site = useMemo<Site>(() => {
    const counted =
      <T,>(action: VisitorAction, set: (value: T) => void) =>
      (value: T) => {
        countHumanAction(action);
        set(value);
      };
    return {
      ...bookmarks,
      ...opened,
      toggleSaved: (show) => {
        if (!bookmarks.isSaved(show.id)) countHumanAction("save_show");
        bookmarks.toggleSaved(show);
      },
      tonight,
      date,
      setDate: counted("change_date", setPicked),
      filters,
      setFilters: (next) => {
        countHumanAction(next.areas === filters.areas ? "change_filters" : "pick_area");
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
  }, [bookmarks.saved, opened.opened, tonight, date, filters, time, sheet]);

  return <SiteContext.Provider value={site}>{children}</SiteContext.Provider>;
}
