import type { ReactNode } from "react";
import { X } from "lucide-react";
import { useSite } from "@/hooks/useSite";
import { NO_FILTERS, filterCount, stylesOf, STYLES, type StyleKey } from "@/lib/shows";
import { barChip } from "@/lib/ui";
import { cn } from "@/lib/utils";
import type { EventWithVenue } from "@/types";

const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

/** Opens the full list of filters, and says how many are on. Stays in view when its strip is too long for the window. */
export function FiltersButton({ className }: { className?: string }) {
  const { filters, openSheet } = useSite();
  const on = filterCount(filters);
  return (
    <button
      type="button"
      onClick={() => openSheet({ name: "filters" })}
      className={cn("min-h-11 flex-none whitespace-nowrap border border-current bg-bar px-3.5 font-bold sticky right-0", className)}
    >
      Filters{on > 0 && ` (${on})`}
    </button>
  );
}

interface FilterStripProps {
  /** The shows being filtered, so only styles that lead somewhere are offered. */
  shows: EventWithVenue[];
  availableStyles?: StyleKey[];
  children?: ReactNode;
}

/** The black strip that stays under the header: one-tap filters, and whatever a page adds below them. */
export function FilterStrip({ shows, availableStyles, children }: FilterStripProps) {
  const { filters, setFilters } = useSite();
  const has = new Set<StyleKey>(availableStyles ?? shows.flatMap(stylesOf));
  const none = filterCount(filters) === 0;
  return (
    <nav
      aria-label="Filters"
      className="sticky top-[--top] z-20 bg-bar py-1.5 pl-4 text-bar-foreground [&_:focus-visible]:outline-accent md:px-7 md:py-2"
    >
      <div className="no-scrollbar flex gap-1 overflow-x-auto pr-4 md:pr-0">
        <button type="button" aria-pressed={none} onClick={() => setFilters(NO_FILTERS)} className={barChip(none)}>
          All
        </button>
        <button
          type="button"
          aria-pressed={filters.prices.includes("free")}
          onClick={() => setFilters({ ...filters, prices: toggle(filters.prices, "free") })}
          className={barChip(filters.prices.includes("free"))}
        >
          Free
        </button>
        {/* Chosen under Filters or on the map, so say so here too, where one tap undoes it. */}
        {filters.prices.includes("paid") && (
          <button type="button" aria-pressed onClick={() => setFilters({ ...filters, prices: toggle(filters.prices, "paid") })} className={barChip(true)}>
            Paid
          </button>
        )}
        {filters.areas.map((area) => (
          <button
            key={area}
            type="button"
            aria-label={`Remove filter: ${area}`}
            onClick={() => setFilters({ ...filters, areas: toggle(filters.areas, area) })}
            className={cn(barChip(true), "inline-flex items-center gap-1.5")}
          >
            {area} <X aria-hidden className="size-4" />
          </button>
        ))}
        {STYLES.filter(({ key, oneTap }) => (oneTap && has.has(key)) || filters.styles.includes(key)).map(({ key, label }) => (
          <button
            key={key}
            type="button"
            aria-pressed={filters.styles.includes(key)}
            onClick={() => setFilters({ ...filters, styles: toggle(filters.styles, key) })}
            className={barChip(filters.styles.includes(key))}
          >
            {label}
          </button>
        ))}
        <FiltersButton className="max-md:-order-1 md:ml-auto" />
      </div>
      {children}
    </nav>
  );
}
