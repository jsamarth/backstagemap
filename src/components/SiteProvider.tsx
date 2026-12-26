import { useMemo, useState, type ReactNode } from "react";
import { useBookmarks } from "@/hooks/useBookmarks";
import { useOpened } from "@/hooks/useOpened";
import { SiteContext, type Sheet, type Site } from "@/hooks/useSite";
import { nycTonight } from "@/lib/dates";
import { countHumanAction } from "@/lib/humanVisits";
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
      <T,>(set: (value: T) => void) =>
      (value: T) => {
        countHumanAction("filter");
        set(value);
      };
    return {
      ...bookmarks,
      ...opened,
      tonight,
      date,
      setDate: counted(setPicked),
      filters,
      setFilters: counted(setFilters),
      time,
      setTime: counted(setTime),
      sheet,
      openSheet: setSheet,
      closeSheet: () => setSheet(null),
    };
    // The two hooks return a new object each render; their contents only change with these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookmarks.saved, opened.opened, tonight, date, filters, time, sheet]);

  return <SiteContext.Provider value={site}>{children}</SiteContext.Provider>;
}
