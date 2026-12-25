import type { EventTypeKey, EventWithVenue } from "@/types";
import { EVENT_TYPE_HEX, EVENT_TYPE_LABELS, formatNeighborhood } from "@/types";
import type { DatePreset } from "@/lib/dates";
import { dayLabel, formatTime, headline, priceLabel, sortEvents } from "@/lib/eventFormat";
import { Button } from "@/components/ui/button";

interface EmptyStateProps {
  preset: DatePreset | null;
  weekendName: string;
  hasOtherFilters: boolean;
  onPreset: (preset: DatePreset) => void;
  onClearFilters: () => void;
}

export function EmptyState({ preset, weekendName, hasOtherFilters, onPreset, onClearFilters }: EmptyStateProps) {
  const when =
    preset === "tonight"
      ? "tonight"
      : preset === "tomorrow"
        ? "tomorrow"
        : preset === "weekend"
          ? weekendName.toLowerCase()
          : "for these filters";
  return (
    <div className="text-center space-y-3 py-6 px-2">
      <p className="text-sm font-body text-foreground">No shows listed {when}.</p>
      <div className="flex flex-wrap justify-center gap-2">
        {preset !== "tomorrow" && (
          <Button size="sm" variant="outline" className="rounded-full text-xs" onClick={() => onPreset("tomorrow")}>
            Tomorrow
          </Button>
        )}
        {preset !== "weekend" && (
          <Button size="sm" variant="outline" className="rounded-full text-xs" onClick={() => onPreset("weekend")}>
            {weekendName}
          </Button>
        )}
        {preset !== "any" && (
          <Button size="sm" variant="outline" className="rounded-full text-xs" onClick={() => onPreset("any")}>
            Any date
          </Button>
        )}
        {hasOtherFilters && (
          <Button size="sm" variant="outline" className="rounded-full text-xs" onClick={onClearFilters}>
            Clear filters
          </Button>
        )}
      </div>
    </div>
  );
}

export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="text-center space-y-3 py-6 px-4">
      <p className="text-sm font-body text-foreground">
        We couldn't load the shows. Check your connection, or try again in a minute.
      </p>
      <Button size="sm" variant="outline" className="rounded-full text-xs" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

/** Ordinary links, so people and search engines can reach the pages for common searches. */
const BROWSE = [
  { href: "/live-music/this-weekend", label: "This weekend" },
  { href: "/open-mics/nyc", label: "Open mics" },
  { href: "/jam-sessions/nyc", label: "Jam sessions" },
  { href: "/jazz/nyc", label: "Jazz" },
  { href: "/live-music/brooklyn", label: "Brooklyn" },
  { href: "/live-music/manhattan", label: "Manhattan" },
  { href: "/live-music/nyc", label: "All pages" },
];

function BrowseLinks() {
  return (
    // Bottom padding on phones keeps the links clear of the floating Map button.
    <nav
      aria-label="Browse live music"
      className="px-4 pt-1 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:pb-4 text-xs text-muted-foreground font-body"
    >
      <span className="block mb-2">Browse as a page</span>
      <span className="flex flex-wrap gap-x-4 gap-y-2">
        {BROWSE.map(({ href, label }) => (
          <a key={href} href={href} className="underline underline-offset-2 hover:text-foreground">
            {label}
          </a>
        ))}
      </span>
    </nav>
  );
}

interface EventListPanelProps extends EmptyStateProps {
  events: EventWithVenue[];
  isLoading: boolean;
  loadFailed: boolean;
  onRetry: () => void;
  date: string | null;
  onSelectEvent: (event: EventWithVenue) => void;
}

export function EventListPanel({ events, isLoading, loadFailed, onRetry, date, onSelectEvent, ...empty }: EventListPanelProps) {
  const sorted = sortEvents(events);
  const multiDay = new Set(sorted.map((e) => e.date)).size > 1;

  return (
    <section
      aria-label="Shows"
      className="fixed z-[15] left-0 right-0 bottom-0 top-[8rem] rounded-t-2xl border-t md:left-4 md:right-auto md:bottom-4 md:w-96 md:rounded-2xl md:border bg-card border-border shadow-xl overflow-y-auto animate-slide-in-bottom"
    >
      <div className="px-4 pt-4 pb-2 sticky top-0 bg-card/95 backdrop-blur-md z-10 border-b border-border">
        <h2 className="font-display font-bold text-base">
          {isLoading ? "Loading shows…" : loadFailed ? "Shows didn't load" : headline(sorted.length, empty.preset, date, empty.weekendName)}
        </h2>
        <p className="text-[11px] text-muted-foreground font-body">Listings can change. Check with the venue before you go.</p>
      </div>

      {isLoading ? (
        <div className="p-4 space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-16 rounded-lg bg-muted animate-pulse" />
          ))}
        </div>
      ) : loadFailed ? (
        <LoadError onRetry={onRetry} />
      ) : sorted.length === 0 ? (
        <EmptyState {...empty} />
      ) : (
        <ul className="p-3 space-y-2">
          {sorted.map((event, i) => {
            const type = event.event_type as EventTypeKey;
            const time = formatTime(event.time_start);
            const showDay = multiDay && (i === 0 || sorted[i - 1].date !== event.date);
            return (
              <li key={event.id}>
                {showDay && (
                  <p className="px-1 pt-2 pb-1 text-[11px] uppercase tracking-wider text-muted-foreground font-body">
                    {dayLabel(event.date)}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => onSelectEvent(event)}
                  className="w-full text-left rounded-lg border border-border bg-accent/30 hover:bg-accent/60 transition-colors p-3"
                >
                  <div className="flex items-center gap-2 text-xs text-muted-foreground font-body">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: EVENT_TYPE_HEX[type] ?? "#A855F7" }} />
                    <span className="text-foreground font-semibold">{time ?? "Time TBA"}</span>
                    <span>· {EVENT_TYPE_LABELS[type] ?? "Live music"}</span>
                    <span className="ml-auto shrink-0">{priceLabel(event)}</span>
                  </div>
                  <p className="mt-1 text-sm font-display font-semibold line-clamp-2">{event.event_name}</p>
                  <p className="text-xs text-muted-foreground font-body truncate">
                    {event.venues.name}
                    {event.venues.neighborhood ? ` · ${formatNeighborhood(event.venues.neighborhood)}` : ""}
                  </p>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {!isLoading && <BrowseLinks />}
    </section>
  );
}
