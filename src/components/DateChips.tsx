import { List, Map as MapIcon } from "lucide-react";
import type { FilterState } from "@/types";
import { activePreset, presetRange, weekendLabel, type DatePreset } from "@/lib/dates";
import { cn } from "@/lib/utils";


interface DateChipsProps {
  filters: FilterState;
  onChange: (filters: FilterState) => void;
  today: string;
  listOpen: boolean;
  onToggleList: () => void;
  count: number;
  hideCount: boolean;
}

export function DateChips({ filters, onChange, today, listOpen, onToggleList, count, hideCount }: DateChipsProps) {
  const active = activePreset(filters.date, filters.dateEnd, today);
  const presets: { key: DatePreset; label: string }[] = [
    { key: "tonight", label: "Tonight" },
    { key: "tomorrow", label: "Tomorrow" },
    { key: "weekend", label: weekendLabel(today) },
    { key: "any", label: "Any date" },
  ];

  return (
    <div className="absolute top-[5rem] left-4 right-4 z-20 flex items-center gap-2">
      <div className="flex items-center gap-2 overflow-x-auto flex-1 min-w-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {presets.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={active === key}
            onClick={() => onChange({ ...filters, ...presetRange(key, today) })}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1.5 text-xs font-body shadow-lg transition-colors",
              active === key
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-card/90 backdrop-blur-md text-muted-foreground border-border hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {/* On wider screens the map stays visible beside the list, so this hides or shows the list. */}
      <button
        type="button"
        onClick={onToggleList}
        className="hidden md:flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-card/90 backdrop-blur-md px-3 py-1.5 text-xs font-body text-foreground shadow-lg hover:bg-accent transition-colors"
      >
        <List className="w-3.5 h-3.5" />
        {listOpen ? "Hide list" : `Show list${hideCount ? "" : ` · ${count}`}`}
      </button>
    </div>
  );
}

/** Phones: a floating Map / List switch at the bottom, above the venue search on the map. */
export function ListMapSwitch({
  listOpen,
  onToggleList,
  count,
  hideCount,
}: Pick<DateChipsProps, "listOpen" | "onToggleList" | "count" | "hideCount">) {
  return (
    <button
      type="button"
      onClick={onToggleList}
      className={cn(
        "md:hidden fixed left-1/2 -translate-x-1/2 z-[16] flex items-center gap-2 rounded-full bg-foreground text-background px-4 py-2.5 text-sm font-body font-semibold shadow-xl",
        listOpen ? "bottom-[calc(1.5rem+env(safe-area-inset-bottom,0px))]" : "bottom-[calc(8rem+env(safe-area-inset-bottom,0px))]",
      )}
    >
      {listOpen ? <MapIcon className="w-4 h-4" /> : <List className="w-4 h-4" />}
      {listOpen ? "Map" : `List${hideCount ? "" : ` · ${count}`}`}
    </button>
  );
}
