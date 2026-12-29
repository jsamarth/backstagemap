import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { weekend } from "@api/_lib/topics";
import { Sheet, SheetButtons } from "@/components/sheets/Sheet";
import { useShows } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { addDaysISO } from "@/lib/dates";
import { countShows } from "@/lib/eventFormat";
import { areaCounts, isAt, matches, NO_FILTERS, STYLES, stylesOf, TIMES_OF_DAY, type StyleKey } from "@/lib/shows";
import { button, option } from "@/lib/ui";

const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="pb-2 pt-[18px] font-bold">{title}</h3>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </section>
  );
}

function Option({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={option(on)}>
      {children}
    </button>
  );
}

export function FiltersSheet() {
  const { date, tonight, filters, setFilters, time, setTime, closeSheet } = useSite();
  const { pathname, search } = useLocation();
  const onWeek = pathname === "/week";
  const onMap = pathname === "/";
  const range = onWeek && new URLSearchParams(search).get("weekend") === "1"
    ? weekend(tonight) : { start: onWeek ? tonight : date, end: onWeek ? addDaysISO(tonight, 6) : date };
  const { shows, isLoading, isPreview, matchedCounts, availableStyles, availableAreas } = useShows(range.start, range.end, true, { filters, time: onMap ? time : null });

  const inTime = onMap && time ? shows.filter((e) => isAt(e, time)) : shows;
  const has = new Set<StyleKey>(availableStyles ?? shows.flatMap(stylesOf));
  const areas = availableAreas ?? areaCounts(shows).map(([area]) => area);
  // A picked area stays on offer on a night when it has nothing, so it can be turned off again.
  const allAreas = [...new Set([...areas, ...filters.areas])].sort((a, b) => a.localeCompare(b));

  return (
    <Sheet title="Filters" onClose={closeSheet}>
      {onMap && (
        <Group title="Time">
          <Option on={!time} onClick={() => setTime(null)}>
            Any time
          </Option>
          {TIMES_OF_DAY.map(({ key, label }) => (
            <Option key={key} on={time === key} onClick={() => setTime(key)}>
              {label}
            </Option>
          ))}
        </Group>
      )}
      <Group title="Genre">
        {STYLES.filter(({ key }) => has.has(key) || filters.styles.includes(key)).map(({ key, label }) => (
          <Option
            key={key}
            on={filters.styles.includes(key)}
            onClick={() => setFilters({ ...filters, styles: toggle(filters.styles, key) })}
          >
            {label}
          </Option>
        ))}
      </Group>
      <Group title="Price">
        {(["free", "paid"] as const).map((price) => (
          <Option
            key={price}
            on={filters.prices.includes(price)}
            onClick={() => setFilters({ ...filters, prices: toggle(filters.prices, price) })}
          >
            {price === "free" ? "Free" : "Paid"}
          </Option>
        ))}
      </Group>
      <Group title="Neighborhood">
        {allAreas.map((area) => (
          <Option
            key={area}
            on={filters.areas.includes(area)}
            onClick={() => setFilters({ ...filters, areas: toggle(filters.areas, area) })}
          >
            {area}
          </Option>
        ))}
      </Group>
      <SheetButtons stick>
        <button type="button" onClick={closeSheet} className={button("solid")}>
          {isLoading ? "Show matching shows" : `Show ${countShows(isPreview ? Object.values(matchedCounts ?? {}).reduce((sum, n) => sum + n, 0) : inTime.filter((e) => matches(e, filters)).length)}`}
        </button>
        <button
          type="button"
          onClick={() => {
            setFilters(NO_FILTERS);
            setTime(null);
          }}
          className={button()}
        >
          Clear all
        </button>
      </SheetButtons>
    </Sheet>
  );
}
