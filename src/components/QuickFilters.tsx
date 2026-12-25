import type { EventWithVenue, FilterState } from "@/types";
import { GENRE_LABELS } from "@/types";
import { cn } from "@/lib/utils";

interface QuickFiltersProps {
  filters: FilterState;
  onChange: (filters: FilterState) => void;
  /** Shows matching every filter except genre, so the genres offered always lead somewhere. */
  events: EventWithVenue[];
}

const toggle = <T extends string>(list: T[], value: T): T[] =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

/** One-tap filters above the list: free, open mics and jams, then the genres on now, most common first. */
export function QuickFilters({ filters, onChange, events }: QuickFiltersProps) {
  const counts = new Map<string, number>();
  for (const e of events) for (const g of e.genres ?? []) counts.set(g, (counts.get(g) ?? 0) + 1);
  // A picked genre stays on offer when no show has it, so it can be turned off again.
  for (const g of filters.genres) if (!counts.has(g)) counts.set(g, 0);
  const genres = [...counts].filter(([g]) => GENRE_LABELS[g]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  const chips = [
    {
      label: "Free",
      on: filters.priceTypes.includes("free"),
      next: { ...filters, priceTypes: toggle(filters.priceTypes, "free") },
    },
    {
      label: "Open mics & jams",
      on: filters.eventTypes.includes("open_mic_jam"),
      next: { ...filters, eventTypes: toggle(filters.eventTypes, "open_mic_jam") },
    },
    ...genres.map(([g]) => ({
      label: GENRE_LABELS[g],
      on: filters.genres.includes(g),
      next: { ...filters, genres: toggle(filters.genres, g) },
    })),
  ];

  return (
    <div
      role="group"
      aria-label="Quick filters"
      className="-mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {chips.map(({ label, on, next }) => (
        <button
          key={label}
          type="button"
          aria-pressed={on}
          onClick={() => onChange(next)}
          className={cn(
            "shrink-0 rounded-full border px-3 py-1.5 text-xs font-body transition-colors",
            on
              ? "bg-primary text-primary-foreground border-primary"
              : "border-border text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
