import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, CalendarDays, LocateFixed, Map as MapIcon, Ticket, X } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { AreaMap } from "@/components/AreaMap";
import { DayStrip } from "@/components/DayStrip";
import { FiltersButton } from "@/components/FilterStrip";
import { Highlight } from "@/components/Highlight";
import { LoadError } from "@/components/LoadError";
import { NoMatches } from "@/components/NoMatches";
import { BARS_KEY } from "@/components/Price";
import { ShowRow } from "@/components/ShowRow";
import { SortMenu } from "@/components/SortMenu";
import { SignInPrompt } from "@/components/SignInPrompt";
import { Skeleton } from "@/components/Skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useShows, useVenue } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { areaName } from "@/lib/areas";
import { addDaysISO } from "@/lib/dates";
import { distanceMiles, type Coordinates } from "@/lib/distances";
import { countShows, dayLabel, longDay, nightName } from "@/lib/eventFormat";
import { countHumanAction, countSight, dayAnalytics, filterAnalytics } from "@/lib/humanVisits";
import { areaCounts, areaOf, byVenue, featureShows, filterCount, filtersInWords, isAt, matches, NO_FILTERS, STYLES, TIMES_OF_DAY } from "@/lib/shows";
import { sortShows } from "@/lib/sorting";
import { button, H1, LINK, option } from "@/lib/ui";
import { cn, venuePath } from "@/lib/utils";

// Back/forward to a list should restore the venue selection. No location information is persisted.
const mapSelections = new Map<string, { venueId: string | null; leftOpened: boolean }>();

interface MapPageProps {
  /** Starts with this venue picked, in its neighborhood. */
  openVenueId?: string;
}

export default function MapPage({ openVenueId }: MapPageProps) {
  const { date, tonight, setDate, filters, setFilters, time, setTime, isLooking, linkNote, sort, setSort, position, setPosition } = useSite();
  const { key: historyKey } = useLocation();
  const prior = mapSelections.get(historyKey);
  const mapSection = useRef<HTMLDivElement>(null);
  const results = useRef<HTMLElement>(null);
  // "Near me" is sorting by distance, with the map moved there too.
  const nearPosition = sort === "distance" ? position : null;
  const [nearRequest, setNearRequest] = useState(0);
  const [venueId, setVenueId] = useState<string | null>(prior ? prior.venueId : openVenueId ?? null);
  const { data: opened } = useVenue(openVenueId ?? "", !!openVenueId);
  const [leftOpened, setLeftOpened] = useState(prior?.leftOpened ?? false);
  useEffect(() => {
    if (mapSelections.size >= 40) mapSelections.delete(mapSelections.keys().next().value!);
    mapSelections.set(historyKey, { venueId, leftOpened });
  }, [historyKey, venueId, leftOpened]);
  const openedArea = !leftOpened && opened?.venue.neighborhood ? areaName(opened.venue.neighborhood) : null;
  const areas = useMemo(
    () => (filters.areas.length || !openedArea ? filters.areas : [openedArea]),
    [filters.areas, openedArea],
  );
  const { shows, isLoading: isFetching, isLocked, isPreview, matchedCounts, previewAreas, loadFailed, retry } =
    useShows(date, date, true, { filters: { ...filters, areas }, time });
  const isLoading = isFetching || isLooking;
  // The venues of a picked neighborhood that have nothing on this night, but do later in the week.
  const week = useShows(date, addDaysISO(date, 6), areas.length > 0 && !isPreview && !isLocked, { filters: { ...filters, areas }, time });
  usePageTitle(openVenueId ? opened && `${opened.venue.name} on the map` : null);

  // The map keeps counting every neighborhood after one is picked, so it's easy to try the next.
  const everywhere = useMemo(
    () => shows.filter((e) => matches(e, { ...filters, areas: [] }) && (!time || isAt(e, time))),
    [shows, filters, time],
  );
  const here = useMemo(
    () => (areas.length ? everywhere.filter((e) => areas.includes(areaOf(e) ?? "")) : everywhere),
    [everywhere, areas],
  );
  const quiet = useMemo(() => {
    const busy = new Set(here.map((e) => e.venue_id));
    const later = areas.length ? byVenue(week.shows.filter((e) => areas.includes(areaOf(e) ?? "") && !busy.has(e.venue_id))) : [];
    // The venue a link opened may have nothing this week. It still gets its place on the map.
    const found = !opened || leftOpened || busy.has(opened.venue.id) || later.some((g) => g.venue.id === opened.venue.id);
    return found ? later : [...later, isPreview ? { ...opened, shows: [] } : opened];
  }, [week.shows, here, areas, opened, leftOpened, isPreview]);
  const quietVenues = useMemo(() => quiet.map((q) => q.venue), [quiet]);

  const pickAreas = (next: string[]) => {
    countHumanAction("use_map", { ...dayAnalytics(date), ...filterAnalytics({ ...filters, areas: next }) });
    setVenueId(null);
    setLeftOpened(true);
    setFilters({ ...filters, areas: next });
  };
  const pickVenue = (id: string) => {
    if (id !== venueId) countHumanAction("pick_venue", { ...dayAnalytics(date), venue_id: id });
    setVenueId((current) => (current === id ? null : id));
    // Zoomed in, the map also shows venues next door to the picked neighborhood.
    const show = everywhere.find((e) => e.venue_id === id);
    const area = show && areaOf(show);
    if (areas.length && area && !areas.includes(area)) setFilters({ ...filters, areas: [area] });
  };

  const selectLocation = (found: Coordinates) => {
    // Do not discard the visitor's current view until they actually share their location.
    if (areas.length || venueId || !leftOpened && openVenueId) {
      setFilters({ ...filters, areas: [] });
      setVenueId(null);
      setLeftOpened(true);
    }
    countHumanAction("change_sort", { sort_by: "distance" });
    setPosition(found);
    setSort("distance");
  };

  const sorted = useMemo(() => sortShows(here, sort ?? "time", position), [here, sort, position]);

  const groups = byVenue(here);
  const picked = [...groups, ...quiet].find((g) => g.venue.id === venueId);
  const counts = previewAreas?.[date] ?? areaCounts(everywhere);
  const previewCount = matchedCounts?.[date] ?? 0;
  const resultCount = picked?.shows.length ?? here.length;
  useEffect(() => {
    if (!isLoading && !isLocked && !loadFailed) countSight("results_presented", {
      ...dayAnalytics(date), ...filterAnalytics(filters), result_count: resultCount, venue_id: venueId ?? undefined,
    });
  }, [date, filters, isLoading, isLocked, loadFailed, venueId, resultCount]);
  const night = nightName(date, tonight);
  const isHome = !picked && !areas.length;
  // What the site is for. It stays above the map on phones, so the map doesn't jump when a neighborhood is picked.
  const Pitch = isHome ? "h1" : "p";
  const List = isHome ? "h2" : "h1";
  const title = picked ? picked.venue.name : areas.length ? areas.join(", ") : night;
  // The neighborhood has its own heading, and a button to leave it.
  const filtered = filtersInWords({ ...filters, areas: [] });
  const featured = (!sort || sort === "time") && !areas.length && !picked && here.length > 8 ? featureShows(here) : [];
  const featuredIds = new Set(featured.map((e) => e.id));
  const scrollTo = (node: HTMLElement | null) => {
    if (!node) return;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const quick = (on = false) => cn(
    "flex min-h-11 items-center justify-center gap-1.5 border border-soft px-2 text-center text-[13px] font-semibold hover:border-foreground md:px-3 md:text-sm",
    on ? "border-foreground bg-accent text-accent-foreground" : "bg-background",
  );
  const chip = "inline-flex min-h-11 shrink-0 items-center gap-1.5 border border-current px-2.5 text-xs font-semibold hover:bg-background hover:text-foreground";
  const active = filterCount(filters) > 0 || areas.length > 0 || !!time || !!nearPosition;
  const clearFilters = () => {
    if (time) setTime(null);
    setFilters(NO_FILTERS);
    if (nearPosition) setSort(null);
    setVenueId(null);
    setLeftOpened(true);
  };
  const lead = isLoading
    ? `Loading ${longDay(date)}.`
    : loadFailed || isLocked
      ? `${longDay(date)}.`
      : picked
        ? picked.venue.address.replace(/, USA$/, "")
        : isPreview
          ? `${countShows(previewCount)} matching on ${longDay(date)}. Showing ${here.length} in this preview.`
          : areas.length
          ? `${countShows(here.length)} at ${groups.length} ${groups.length === 1 ? "venue" : "venues"} on ${longDay(date)}.`
          : `${countShows(here.length)} on ${longDay(date)}.`;

  return (
    <div className="md:grid md:grid-cols-[400px_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:items-start xl:grid-cols-[460px_minmax(0,1fr)]">
      {/* The map stays mounted when visitors jump between it and the results below. */}
      <div className="max-md:flex max-md:flex-col md:contents">
        <div className={cn("flex-none px-4 pb-4 pt-4 md:col-start-1 md:row-start-1 md:px-7 md:pb-2 md:pt-7", !isHome && "md:hidden")}>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-[.19em] text-muted-foreground">New York City · Your independent gig guide</p>
          <Pitch className="text-balance text-[30px] font-extrabold leading-[.98] tracking-[-.015em] stretch-tight md:text-[44px]">
            Live music {/^To/.test(night) ? night.toLowerCase() : `on ${night}`} at the small spots in your neighborhood
          </Pitch>
          <p className="pt-2 text-[15px] text-muted-foreground md:pt-3 md:text-base">{linkNote ?? (isLocked ? "Tonight is open to everyone." : "Tap your area to see who's playing.")}</p>
          <div role="group" aria-label="Quick discovery" className="mt-4 grid grid-cols-2 gap-1.5 min-[520px]:grid-cols-4 md:grid-cols-2">
            <button type="button" className={quick(date === tonight)} aria-pressed={date === tonight} onClick={() => setDate(tonight)}>
              Tonight
            </button>
            <Link to="/week?weekend=1" className={quick()}><CalendarDays aria-hidden className="size-4" /> This weekend</Link>
            <button type="button" className={quick(filters.prices.includes("free"))} aria-pressed={filters.prices.includes("free")}
              onClick={() => setFilters({ ...filters, prices: filters.prices.includes("free") ? filters.prices.filter((p) => p !== "free") : ["free"] })}>
              <Ticket aria-hidden className="size-4" /> Free
            </button>
            <button type="button" className={quick(!!nearPosition && isHome)} aria-pressed={!!nearPosition && isHome} disabled={!navigator.geolocation}
              onClick={() => {
                if (nearPosition && isHome) { setSort(null); return; }
                setNearRequest((n) => n + 1);
                if (window.innerWidth < 768) scrollTo(mapSection.current);
              }}>
              <LocateFixed aria-hidden className="size-4" /> Near me
            </button>
          </div>
        </div>
        <div ref={mapSection} tabIndex={-1} role="region" aria-label="Map controls and neighborhoods" className="relative flex min-h-0 scroll-mt-[--top] flex-col focus:outline-none max-md:border-y max-md:border-soft md:col-start-2 md:row-span-2 md:row-start-1 md:sticky md:top-[--top] md:h-[calc(100dvh-var(--top)-var(--banner,0px))] md:border-l">
          <nav
            aria-label="Time of day"
            className="no-scrollbar flex flex-none overflow-x-auto bg-bar px-3 py-2 md:gap-1 md:px-4 text-bar-foreground [&_:focus-visible]:outline-accent"
          >
            {[{ key: null, label: "All" }, ...TIMES_OF_DAY].map(({ key, label }) => (
              <button
                key={label}
                type="button"
                aria-pressed={time === key}
                onClick={() => setTime(key)}
                className={cn(
                  "min-h-11 flex-none whitespace-nowrap px-2.5 text-sm font-semibold md:px-4 md:text-base",
                  time === key && "bg-accent text-accent-foreground",
                )}
              >
                {label}
              </button>
            ))}
            <FiltersButton className="ml-auto max-md:px-2.5" />
          </nav>
          {active && (
            <div className="flex-none border-b border-soft bg-background px-3 py-1.5 md:px-4">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 text-xs font-semibold text-muted-foreground" aria-live="polite">
                  {filtered || (time ? "Showing a time of day." : nearPosition ? (isPreview ? "Closest preview venues first." : "Closest venues first.") : "Selected neighborhoods.")}
                </p>
                <button type="button" onClick={clearFilters} className="min-h-11 shrink-0 px-2 text-sm font-bold underline underline-offset-[3px]">Clear</button>
              </div>
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1" aria-label="Active filters">
                {filters.styles.map((style) => <button key={style} type="button" className={chip} onClick={() => setFilters({ ...filters, styles: filters.styles.filter((s) => s !== style) })}>
                  {STYLES.find((s) => s.key === style)?.label} <X aria-hidden className="size-3.5" /><span className="sr-only"> Remove filter</span>
                </button>)}
                {filters.prices.map((price) => <button key={price} type="button" className={chip} onClick={() => setFilters({ ...filters, prices: filters.prices.filter((p) => p !== price) })}>
                  {price === "free" ? "Free" : "Paid"} <X aria-hidden className="size-3.5" /><span className="sr-only"> Remove filter</span>
                </button>)}
                {areas.map((area) => <button key={area} type="button" className={chip} onClick={() => pickAreas(areas.filter((a) => a !== area))}>
                  {area} <X aria-hidden className="size-3.5" /><span className="sr-only"> Remove filter</span>
                </button>)}
                {time && <button type="button" className={chip} onClick={() => setTime(null)}>{TIMES_OF_DAY.find((t) => t.key === time)?.label} <X aria-hidden className="size-3.5" /><span className="sr-only"> Remove filter</span></button>}
                {nearPosition && <button type="button" className={chip} onClick={() => setSort(null)}>Near me <X aria-hidden className="size-3.5" /><span className="sr-only"> Remove filter</span></button>}
              </div>
            </div>
          )}
          <div className="relative min-h-0 max-md:h-[clamp(260px,46dvh,430px)] md:flex-1">
            <AreaMap
              shows={everywhere}
              quietVenues={quietVenues}
              previewAreaCounts={isPreview ? counts : undefined}
              areas={areas}
              onPickArea={(area) => pickAreas([area])}
              venueId={venueId}
              onPickVenue={pickVenue}
              locateRequest={nearRequest}
              onLocationSelect={selectLocation}
            />
            <button type="button" aria-controls="show-results" onClick={() => scrollTo(results.current)} className="absolute top-3 left-3 z-[4] inline-flex min-h-11 items-center gap-2 border border-foreground bg-background px-3.5 text-sm font-bold shadow-sm md:hidden">
              {isLoading || loadFailed || isLocked ? "View shows" : `View ${countShows(resultCount)}`} <ArrowDown aria-hidden className="size-4" />
            </button>
          </div>
        </div>
      </div>

      <section id="show-results" ref={results} tabIndex={-1} aria-label="Shows" className="scroll-mt-[--top] px-4 pb-6 focus:outline-none md:col-start-1 md:px-7 md:pb-[30px]">
        <button type="button" onClick={() => scrollTo(mapSection.current)} className="my-2 inline-flex min-h-11 items-center gap-2 text-sm font-bold md:hidden">
          <MapIcon aria-hidden className="size-4" /> Back to map
        </button>
        <DayStrip className="max-md:-mx-4 max-md:border-x-0 max-md:border-t-0 md:mt-5" />
        {(picked || areas.length > 0) && (
          <button
            type="button"
            onClick={() => (picked ? setVenueId(null) : pickAreas([]))}
            className="mt-4 min-h-11 border-[1.5px] border-foreground px-4 font-bold"
          >
            {picked && areas.length ? `Back to ${areas.join(", ")}` : "Show all neighborhoods"}
          </button>
        )}
        <List className={cn(H1, "pt-4 text-4xl leading-[.95] md:pt-5 md:leading-[.95]", isHome ? "md:text-4xl" : "md:text-[46px]")}>
          {title}
        </List>
        <p className="pb-4 pt-3 text-[15px] leading-relaxed text-muted-foreground md:text-base">
          {lead}
          {isHome && !isLoading && !loadFailed && !isLocked && (
            <>
              {" "}
              <Highlight>Highlighted</Highlight> shows are free. {BARS_KEY} Listings aren't always right, so check with the venue before you head out.
            </>
          )}
        </p>

        {!picked && !areas.length && counts.length > 0 && (
          <div role="group" aria-label="Neighborhoods" className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4 pb-4 md:-mx-7 md:px-7">
            {counts.map(([area, n]) => (
              <button key={area} type="button" onClick={() => pickAreas([area])} className={cn(option(false), "flex-none whitespace-nowrap border-soft bg-muted hover:border-foreground")}>
                {area} <b>{n}</b>
              </button>
            ))}
          </div>
        )}

        {isHome && (
          <Link to="/venues" className={cn(LINK, "mb-3 inline-flex min-h-11 items-center")}>
            See all venues
          </Link>
        )}

        {!isLoading && !loadFailed && !isLocked && !picked && here.length > 1 && (
          <SortMenu className="pb-4" {...(areas.length > 0 && { usual: "Venue", offerTime: true })} />
        )}

        {isLoading ? (
          <Skeleton />
        ) : loadFailed ? (
          <div className="-mx-4 md:-mx-7">
            <LoadError onRetry={retry} />
          </div>
        ) : isLocked ? (
          <SignInPrompt night={date} />
        ) : picked ? (
          <>
            <Link to={venuePath(picked.venue)} onClick={() => countHumanAction("open_venue", { venue_id: picked.venue.id, ...dayAnalytics(date) })} className={button("solid", "mb-4 max-md:flex")}>
              See all shows at this venue
            </Link>
            {picked.shows[0]?.date !== date && (
              <p className="pb-4">
                Nothing listed on {longDay(date)}.{picked.shows.length > 0 && " Coming up:"}
              </p>
            )}
            <ul>
              {picked.shows.map((e) => (
                <ShowRow key={e.id} show={e} narrow hideVenue dated={e.date !== date} />
              ))}
            </ul>
          </>
        ) : areas.length ? (
          <>
            {here.length === 0 && <p className="pb-4">{isPreview ? "Nothing matches here in the preview." : "Nothing listed here for this night and these filters."}</p>}
            {sort && here.length > 0 ? (
              <ul className="pb-5">
                {sorted.map((e) => (
                  <ShowRow key={e.id} show={e} narrow miles={nearPosition ? distanceMiles(nearPosition, e.venues) : undefined} />
                ))}
              </ul>
            ) : groups.map(({ venue, shows }) => (
              <section key={venue.id} className="pb-5">
                <h2>
                  <button type="button" onClick={() => pickVenue(venue.id)} className="min-h-11 text-left text-2xl font-extrabold leading-tight stretch-tight hover:underline">
                    {venue.name}
                  </button>
                </h2>
                <ul>
                  {shows.map((e) => (
                    <ShowRow key={e.id} show={e} narrow hideVenue />
                  ))}
                </ul>
              </section>
            ))}
            {quiet.length > 0 && (
              <section className="border-t border-soft pt-4">
                <h2 className="pb-1 text-2xl font-extrabold leading-tight stretch-tight">Also here, later on</h2>
                <ul>
                  {quiet.map(({ venue, shows }) => (
                    <li key={venue.id} className="border-t first:border-t-0">
                      <button type="button" onClick={() => pickVenue(venue.id)} className="group flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left">
                        <span className="font-bold group-hover:underline">{venue.name}</span>
                        {shows.length > 0 && <span className="flex-none text-sm">Next: {dayLabel(shows[0].date)}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        ) : here.length === 0 && isPreview ? (
          <p className="pb-3">No matching shows in this preview. Try changing the filters.</p>
        ) : here.length === 0 ? (
          <div className="-mx-4 md:-mx-7">
            <NoMatches />
          </div>
        ) : (
          <>
            {featured.length > 0 && (
              <div className="mb-7 border-y border-soft bg-muted/60 px-3 pb-1 pt-3">
                <h3 className="mb-1 text-lg font-bold">Start here</h3>
                <p className="mb-3 text-xs text-muted-foreground">A few options with useful details, across different venues.</p>
                <ul>{featured.map((e) => <ShowRow key={e.id} show={e} narrow />)}</ul>
              </div>
            )}
            {featured.length > 0 && <h3 className="mb-3 text-xl font-bold">More {night.toLowerCase()}</h3>}
            <ul>
              {sorted.filter((e) => !featuredIds.has(e.id)).map((e) => (
                <ShowRow key={e.id} show={e} narrow miles={nearPosition ? distanceMiles(nearPosition, e.venues) : undefined} />
              ))}
            </ul>
          </>
        )}
        {!isLoading && !loadFailed && isPreview && (
          <div className="border-t pt-6">
            <SignInPrompt night={date} count={picked ? undefined : previewCount} shown={picked ? picked.shows.length : here.length} />
          </div>
        )}
      </section>
    </div>
  );
}
