import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AreaMap } from "@/components/AreaMap";
import { DayStrip } from "@/components/DayStrip";
import { FiltersButton } from "@/components/FilterStrip";
import { Highlight } from "@/components/Highlight";
import { LoadError } from "@/components/LoadError";
import { NoMatches } from "@/components/NoMatches";
import { BARS_KEY } from "@/components/Price";
import { ShowRow } from "@/components/ShowRow";
import { SignInPrompt } from "@/components/SignInPrompt";
import { Skeleton } from "@/components/Skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useShows, useVenue } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { areaName } from "@/lib/areas";
import { addDaysISO } from "@/lib/dates";
import { countShows, dayLabel, longDay, nightName } from "@/lib/eventFormat";
import { countHumanAction } from "@/lib/humanVisits";
import { areaCounts, areaOf, byVenue, filtersInWords, isAt, matches, NO_FILTERS, TIMES_OF_DAY } from "@/lib/shows";
import { button, H1, LINK, option } from "@/lib/ui";
import { cn, venuePath } from "@/lib/utils";

interface MapPageProps {
  /** Starts with this venue picked, in its neighborhood. */
  openVenueId?: string;
}

export default function MapPage({ openVenueId }: MapPageProps) {
  const { date, tonight, filters, setFilters, time, setTime, isLooking, linkNote } = useSite();
  const [venueId, setVenueId] = useState<string | null>(openVenueId ?? null);
  const { data: opened } = useVenue(openVenueId ?? "", !!openVenueId);
  const [leftOpened, setLeftOpened] = useState(false);
  const { shows, isLoading: isFetching, isLocked, loadFailed, retry } = useShows(date, date);
  const isLoading = isFetching || isLooking;
  const openedArea = !leftOpened && opened?.venue.neighborhood ? areaName(opened.venue.neighborhood) : null;
  const areas = useMemo(
    () => (filters.areas.length || !openedArea ? filters.areas : [openedArea]),
    [filters.areas, openedArea],
  );
  // The venues of a picked neighborhood that have nothing on this night, but do later in the week.
  const week = useShows(date, addDaysISO(date, 6), areas.length > 0);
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
    return found ? later : [...later, opened];
  }, [week.shows, here, areas, opened, leftOpened]);
  const quietVenues = useMemo(() => quiet.map((q) => q.venue), [quiet]);

  const pickAreas = (next: string[]) => {
    countHumanAction("use_map");
    setVenueId(null);
    setLeftOpened(true);
    setFilters({ ...filters, areas: next });
  };
  const pickVenue = (id: string) => {
    if (id !== venueId) countHumanAction("pick_venue");
    setVenueId((current) => (current === id ? null : id));
    // Zoomed in, the map also shows venues next door to the picked neighborhood.
    const show = everywhere.find((e) => e.venue_id === id);
    const area = show && areaOf(show);
    if (areas.length && area && !areas.includes(area)) setFilters({ ...filters, areas: [area] });
  };

  const groups = byVenue(here);
  const picked = [...groups, ...quiet].find((g) => g.venue.id === venueId);
  const counts = areaCounts(everywhere);
  const night = nightName(date, tonight);
  const isHome = !picked && !areas.length;
  // What the site is for. It stays above the map on phones, so the map doesn't jump when a neighborhood is picked.
  const Pitch = isHome ? "h1" : "p";
  const List = isHome ? "h2" : "h1";
  const title = picked ? picked.venue.name : areas.length ? areas.join(", ") : night;
  // The neighborhood has its own heading, and a button to leave it.
  const filtered = filtersInWords({ ...filters, areas: [] });
  const lead = isLoading
    ? `Loading ${longDay(date)}.`
    : loadFailed || isLocked
      ? `${longDay(date)}.`
      : picked
        ? picked.venue.address.replace(/, USA$/, "")
        : areas.length
          ? `${countShows(here.length)} at ${groups.length} ${groups.length === 1 ? "venue" : "venues"} on ${longDay(date)}.`
          : `${countShows(here.length)} on ${longDay(date)}.`;

  return (
    <div className="md:grid md:grid-cols-[400px_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:items-start xl:grid-cols-[460px_minmax(0,1fr)]">
      {/* On phones this fits between the header and the tabs, with the nights just in view below the map. */}
      <div className="max-md:flex max-md:max-h-[calc(100dvh-var(--top)-var(--banner,0px)-env(safe-area-inset-bottom,0px)-115px)] max-md:min-h-[440px] max-md:flex-col md:contents">
        <div className={cn("flex-none px-4 pb-3 pt-3.5 md:col-start-1 md:row-start-1 md:px-7 md:pb-0 md:pt-6", !isHome && "md:hidden")}>
          <Pitch className="text-balance text-[27px] font-extrabold leading-none tracking-[-.01em] stretch-tight md:text-[46px] md:leading-[.95]">
            Live music {/^To/.test(night) ? night.toLowerCase() : `on ${night}`} at the small spots in your neighborhood
          </Pitch>
          <p className="pt-1.5 md:pt-3 md:text-lg">{linkNote ?? (isLocked ? "Tonight is open to everyone." : "Tap your area to see who's playing.")}</p>
        </div>
        <div className="flex min-h-0 flex-col max-md:border-b-4 md:col-start-2 md:row-span-2 md:row-start-1 md:sticky md:top-[--top] md:h-[calc(100dvh-var(--top)-var(--banner,0px))] md:border-l">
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
                  "min-h-11 flex-none whitespace-nowrap px-2 text-[17px] font-extrabold stretch-tight md:px-4 md:text-xl",
                  time === key && "bg-accent text-accent-foreground",
                )}
              >
                {label}
              </button>
            ))}
            <FiltersButton className="ml-auto max-md:px-2.5" />
          </nav>
          {filtered && (
            <div className="flex flex-none items-center gap-3 bg-bar pl-5 pr-3 text-bar-foreground [&_:focus-visible]:outline-accent md:pl-8 md:pr-4">
              <p className="min-w-0 flex-1 font-bold text-accent">{filtered}</p>
              <button
                type="button"
                onClick={() => setFilters({ ...NO_FILTERS, areas: filters.areas })}
                className="min-h-11 flex-none px-2.5 font-bold underline underline-offset-[3px]"
              >
                Clear
              </button>
            </div>
          )}
          <div className="min-h-0 max-md:h-[430px] max-md:shrink md:flex-1">
            <AreaMap
              shows={everywhere}
              quietVenues={quietVenues}
              areas={areas}
              onPickArea={(area) => pickAreas([area])}
              venueId={venueId}
              onPickVenue={pickVenue}
            />
          </div>
        </div>
      </div>

      <section aria-label="Shows" className="px-4 pb-6 md:col-start-1 md:px-7 md:pb-[30px]">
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
        <p className="pb-4 pt-3 text-[17px] md:text-lg">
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
              <button key={area} type="button" onClick={() => pickAreas([area])} className={cn(option(false), "flex-none whitespace-nowrap")}>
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
            <Link to={venuePath(picked.venue)} onClick={() => countHumanAction("open_venue")} className={button("solid", "mb-4 max-md:flex")}>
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
            {here.length === 0 && <p className="pb-4">Nothing listed here for this night and these filters.</p>}
            {groups.map(({ venue, shows }) => (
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
              <section className="border-t-4 pt-4">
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
        ) : here.length === 0 ? (
          <div className="-mx-4 md:-mx-7">
            <NoMatches />
          </div>
        ) : (
          <ul>
            {here.map((e) => (
              <ShowRow key={e.id} show={e} narrow />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
