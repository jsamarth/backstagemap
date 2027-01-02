import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { ArrowLeft, Bookmark, CalendarPlus, ExternalLink, MapPin, Share2 } from "lucide-react";
import { isActuallyFree } from "@api/_lib/listingFacts";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { OtherDates } from "@/components/OtherDates";
import { Highlight } from "@/components/Highlight";
import { LoadError } from "@/components/LoadError";
import { ConfidenceBars } from "@/components/Price";
import { ShowRow } from "@/components/ShowRow";
import { Skeleton } from "@/components/Skeleton";
import { useEventAnalytics } from "@/hooks/useEventAnalytics";
import { eventTitle } from "@api/_lib/seo";
import { usePageTitle } from "@/hooks/usePageTitle";
import { performerLinks, usePerformers } from "@/hooks/usePerformers";
import { useEventDates, useShow, useShows, useVenue } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { useToast } from "@/hooks/use-toast";
import { downloadCalendarEvent } from "@/lib/calendar";
import { dayLabel, formatTime, knownPrice, longDay, priceConfidence, priceLabel, timesLabel, type Confidence } from "@/lib/eventFormat";
import { countHumanAction, countSight, listingAnalytics, showAnalytics } from "@/lib/humanVisits";
import { areaOf, genreLabel, placeOf, typeLabel } from "@/lib/shows";
import spotifyGreen from "@/assets/spotify-green.svg";
import spotifyWhite from "@/assets/spotify-white.svg";
import { GenreSwatch } from "@/components/GenreSwatch";
import { VenueMap } from "@/components/VenueMap";
import { genreLook } from "@/lib/genreLook";
import { button, H1, H2, LINK } from "@/lib/ui";
import { cn, directionsUrl, venuePath } from "@/lib/utils";
import type { EventWithVenue } from "@/types";

const WHY: Record<Confidence, string> = {
  high: "The venue's site states this price for this show.",
  medium: "It's on the venue's site, but may not be for this exact show.",
  low: "We haven't confirmed this price. Check with the venue.",
};

function PriceDetails({ show }: { show: EventWithVenue }) {
  const price = knownPrice(show);
  const level = priceConfidence(show);
  const kind = show.price_type === "cover" ? "There is a cover charge" : show.price_type === "ticketed" ? "It has tickets" : null;
  return (
    <dd>
      <span className="flex flex-wrap items-baseline gap-x-3">
        {isActuallyFree(show) ? (
          <Highlight>
            <strong>Free</strong>
          </Highlight>
        ) : (
          <strong>{priceLabel(show)}</strong>
        )}
        {price && (
          <span className="inline-flex items-baseline gap-2 text-base">
            <ConfidenceBars level={level} />
            <span aria-hidden>{level[0].toUpperCase() + level.slice(1)} price confidence</span>
          </span>
        )}
      </span>
      <span className="mt-0.5 block text-base text-muted-foreground">
        {price ? WHY[level] : `${kind ? `${kind}, but we` : "We"} haven't found the amount.`}
      </span>
    </dd>
  );
}

/** Spotify's rules: its full logo, green only on plain white, and room around it. */
function SpotifyLink({ name, url, isSearch, showId }: { name: string; url: string; isSearch: boolean; showId: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={isSearch ? `Search for ${name} on Spotify` : `${name} on Spotify`}
      onClick={() => countHumanAction("listen", { event_id: showId })}
      className="flex-none border-[1.5px] border-foreground p-[18px]"
    >
      <img src={spotifyGreen} alt="" width={112} height={35} className="block dark:hidden" />
      <img src={spotifyWhite} alt="" width={112} height={35} className="hidden dark:block" />
    </a>
  );
}

function Listen({ showId, className }: { showId: string; className?: string }) {
  const { data: performers = [] } = usePerformers(showId);
  if (!performers.length) return null;
  const acts = performers.map((p) => {
    const links = performerLinks(p);
    return { ...p, spotify: links.find((l) => l.label.endsWith("Spotify")), others: links.filter((l) => !l.label.endsWith("Spotify")) };
  });
  return (
    <section className={className}>
      <h2 className={H2}>Listen first</h2>
      {acts.some((a) => a.spotify?.label === "Search Spotify") && (
        <p className="pt-1.5 text-base text-muted-foreground">
          {acts.every((a) => a.spotify?.label === "Search Spotify")
            ? "The Spotify buttons search for that name."
            : "Some Spotify buttons search for the name, because we don't know the act's page."}
        </p>
      )}
      <ul className="pt-3.5">
        {acts.map(({ id, name, spotify, others }) => (
          <li key={id} className="flex items-center justify-between gap-4 border-t py-3">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <b className="block text-[22px] font-[750] leading-[1.15] stretch-tight">{name}</b>
              {others.length > 0 && (
                <span className="flex flex-wrap gap-x-3.5">
                  {others.map(({ label, url }) => (
                    <a key={label} href={url} target="_blank" rel="noopener noreferrer" onClick={() => countHumanAction("listen", { event_id: showId })} className={`${LINK} py-1.5 text-base`}>
                      {label}
                    </a>
                  ))}
                </span>
              )}
            </div>
            {spotify && <SpotifyLink showId={showId} name={name} url={spotify.url} isSearch={spotify.label === "Search Spotify"} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function NextAtVenue({ show }: { show: EventWithVenue }) {
  const { data } = useVenue(show.venue_id);
  const next = (data?.shows ?? []).filter((e) => e.date > show.date).slice(0, 4);
  if (!next.length) return null;
  return (
    <section className="max-w-[1240px] px-4 pt-9 md:px-7">
      <div className="flex items-baseline justify-between gap-4 pb-4">
        <h2 className={H2}>Next at {show.venues.name}</h2>
        <Link to={venuePath(show.venues)} onClick={() => countHumanAction("open_venue", { venue_id: show.venue_id })} className={`${LINK} flex-none`}>
          All shows
        </Link>
      </div>
      <ul>
        {next.map((e) => (
          <ShowRow key={e.id} show={e} dated hideVenue />
        ))}
      </ul>
    </section>
  );
}

/** Roughly how wide the giant time is, in its own font size, so that every time fills its column. */
const widthInEm = (text: string) => [...text].reduce((sum, c) => sum + (c === "M" ? 0.6 : c === ":" || c === " " ? 0.2 : 0.45), 0);

function Vote({ showId }: { showId: string }) {
  const { getRating, submitVote } = useEventAnalytics();
  const [voted, setVoted] = useState(() => !!getRating(showId));
  if (voted) return <span>Thanks for checking.</span>;
  const vote = (v: "up" | "down") => {
    setVoted(true);
    countHumanAction(v === "up" ? "vote_right" : "vote_wrong", { event_id: showId });
    void submitVote(showId, v);
  };
  return (
    <>
      <span>Are these details right?</span>
      {(["up", "down"] as const).map((v) => (
        <button key={v} type="button" onClick={() => vote(v)} className="min-h-11 border-[1.5px] border-foreground px-4 font-bold">
          {v === "up" ? "Yes" : "No"}
        </button>
      ))}
    </>
  );
}

function LaterThatNight({ show }: { show: EventWithVenue }) {
  const { shows } = useShows(show.date, show.date);
  const { list, area } = useMemo(() => {
    const later = shows.filter((e) => e.id !== show.id && show.time_start && e.time_start && e.time_start > show.time_start);
    const area = areaOf(show);
    const near = area ? later.filter((e) => areaOf(e) === area) : [];
    return near.length ? { list: near.slice(0, 4), area } : { list: later.slice(0, 4), area: null };
  }, [shows, show]);
  if (!list.length) return null;
  return (
    <section className="max-w-[1240px] px-4 pb-9 pt-9 md:px-7 md:pb-12">
      <h2 className={`${H2} pb-4`}>Later that night{area && ` in ${area}`}</h2>
      <ul>
        {list.map((e) => (
          <ShowRow key={e.id} show={e} />
        ))}
      </ul>
    </section>
  );
}

export default function ShowPage() {
  const { eventId = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const { isSaved, toggleSaved, openSheet, rememberOpened } = useSite();
  const { trackView, trackSourceClick } = useEventAnalytics();
  const { data: show, isPending, isError, refetch } = useShow(eventId);
  const dates = useEventDates(show?.recurring_id);
  const gone = show === null;
  usePageTitle(show ? eventTitle(show) : undefined, true);

  useEffect(() => {
    if (!gone) return;
    navigate("/", { replace: true });
    toast({ title: "Event not found", description: "This event may have been removed." });
  }, [gone, navigate, toast]);

  useEffect(() => {
    if (!show) return;
    void trackView(show.id);
    countSight("view_show", showAnalytics(show));
    rememberOpened(show);
    // Once per show, not whenever the data is refreshed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show?.id]);

  if (isError) return <LoadError onRetry={() => void refetch()} />;
  if (isPending || !show) {
    return (
      <div className="px-4 pt-6 md:px-7">
        <Skeleton shows={3} />
      </div>
    );
  }

  const bigTime = formatTime(show.time_start) ?? dayLabel(show.date).slice(5);
  const look = genreLook(show);
  const time = timesLabel(show);
  const until = formatTime(show.time_end);
  const saved = isSaved(show.id);
  const genre = genreLabel(show);
  const type = typeLabel(show);
  const listing = show.source_url ?? show.venues.website_url;
  const link_kind = listingAnalytics(show.source_url, show.venues.website_url);
  const listingLabel = link_kind === "ticket" ? "Tickets" : link_kind === "venue_site" ? "Venue website" : "Venue listing";
  const term = "text-sm font-semibold text-muted-foreground";

  return (
    <>
      <article className="mx-auto max-w-[1440px] px-4 pb-7 pt-[18px] md:px-7 md:pb-10 md:pt-7">
        <button type="button" onClick={() => location.state?.fromResults ? navigate(-1) : navigate("/")} className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm font-bold hover:underline">
          <ArrowLeft aria-hidden className="size-4" /> Back to results
        </button>
        {/* On a computer the time and the map share the left column. On a phone everything is one column, in this order. */}
        <div className="grid gap-7 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:grid-rows-[auto_1fr_auto_auto] md:gap-x-7 xl:gap-x-14">
        <div aria-hidden className="flex items-center gap-3.5">
          <p className="min-w-0 flex-1 [container-type:inline-size]">
            <span
              className="block whitespace-nowrap font-extrabold leading-[.8] tracking-[-.02em] text-[--genre] stretch-narrow dark:text-[--genre-dark]"
              style={
                {
                  "--genre": look.text[0],
                  "--genre-dark": look.text[1],
                  fontSize: `min(${(96 / widthInEm(bigTime)).toFixed(1)}cqw, 290px)`,
                } as CSSProperties
              }
            >
              {bigTime}
            </span>
          </p>
          <img src={look.picture} alt="" className="h-28 w-[118px] flex-none object-cover object-top md:hidden" />
        </div>
        <div className="min-w-0 md:col-start-2 md:row-span-2 md:row-start-1">
          <div className="flex items-start gap-7">
            <header className="min-w-0 flex-1">
              <p className="mb-3 text-xs font-bold uppercase tracking-[.18em] text-muted-foreground">{placeOf(show)} · Gig guide</p>
              <h1 className={cn(H1, "[overflow-wrap:anywhere] md:text-[clamp(44px,4.8vw,72px)]")}>
                {isActuallyFree(show) ? <mark className="box-decoration-clone bg-accent px-[.08em] text-accent-foreground">{show.event_name}</mark> : show.event_name}
              </h1>
              {show.artist_name && show.artist_name !== show.event_name && <p className="pt-3 text-lg font-semibold">{show.artist_name}</p>}
            </header>
            <img src={look.picture} alt="" className="hidden h-[246px] w-[200px] flex-none object-cover lg:block" />
          </div>
          <dl className="grid grid-cols-[70px_minmax(0,1fr)] items-baseline gap-x-3 gap-y-3 border-y border-soft bg-muted/60 px-4 py-5 text-base mt-6 md:grid-cols-[85px_minmax(0,1fr)] md:gap-x-4 md:gap-y-4 md:px-5 md:py-6 md:text-[17px] [overflow-wrap:anywhere]">
            <dt className={term}>When</dt>
            <dd>
              <span className="block font-bold">{longDay(show.date)}</span>
              {time ? <span className="block text-2xl font-extrabold tracking-tight stretch-tight">{time}</span> : <span>Start time not listed</span>}
              {time && until && <span className="block text-sm text-muted-foreground">Until {until}</span>}
            </dd>
            {dates.some((e) => e.id !== show.id) && (
              <>
                <dt className={term}>Repeats</dt>
                <dd>
                  <OtherDates key={show.id} dates={dates} except={show.id} className="-my-2.5" />
                </dd>
              </>
            )}
            <dt className={term}>Where</dt>
            <dd>
              <Link to={venuePath(show.venues)} onClick={() => countHumanAction("open_venue", showAnalytics(show))} className={LINK}>
                {show.venues.name}
              </Link>
              <br />
              {show.venues.address.replace(/, USA$/, "")}
            </dd>
            <dt className={term}>Area</dt>
            <dd>{placeOf(show)}</dd>
            <dt className={term}>Price</dt>
            <PriceDetails show={show} />
            {genre && (
              <>
                <dt className={term}>Genre</dt>
                <dd>
                  <GenreSwatch show={show} className="mr-2" />
                  {genre}
                </dd>
              </>
            )}
            {type && (
              <>
                <dt className={term}>Type</dt>
                <dd>{type}</dd>
              </>
            )}
          </dl>
          <div className="mt-6">
            <p className="mb-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">Make a night of it</p>
            <div className="flex flex-wrap gap-2">
            {listing && (
              <a
                href={listing}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  void trackSourceClick(show.id);
                  countHumanAction(link_kind === "ticket" ? "open_tickets" : "open_venue_listing", { ...showAnalytics(show), link_kind });
                }}
                className={button("solid")}
              >
                {listingLabel}
                <ExternalLink aria-hidden className="size-4" />
              </a>
            )}
            <button type="button" aria-pressed={saved} onClick={() => toggleSaved(show)} className={button()}>
              <Bookmark aria-hidden className={cn("size-4", saved && "fill-current")} /> {saved ? "Saved" : "Save"}
            </button>
            <button type="button" onClick={() => openSheet({ name: "share", show })} className={button()}>
              <Share2 aria-hidden className="size-4" /> Share
            </button>
            <a
              href={directionsUrl(show.venues)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => countHumanAction("get_directions", showAnalytics(show))}
              className={button()}
            >
              <MapPin aria-hidden className="size-4" /> Directions
            </a>
            <button type="button" className={button()} onClick={() => {
              downloadCalendarEvent(show);
              countHumanAction("add_calendar", showAnalytics(show));
              toast({ title: "Calendar file downloaded", description: "Open it in your calendar app." });
            }}>
              <CalendarPlus aria-hidden className="size-4" /> Add to calendar
            </button>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">{link_kind === "ticket" ? "Check ticket availability and details with the provider." : link_kind === "event_source" ? "Check the venue listing for changes and ticket details." : "Check the venue website for show details and changes."}</p>
          </div>
        </div>
        <VenueMap venue={show.venues} color={look.color} on={look.on} className="md:col-start-1 md:row-span-3 md:row-start-2" />
        <Listen showId={show.id} className="min-w-0 md:col-start-2" />
          <div className="flex flex-wrap items-center gap-2 border-t border-soft pt-4 text-sm text-muted-foreground md:col-start-2">
            <Vote key={show.id} showId={show.id} />
            <button
              type="button"
              onClick={() => openSheet({ name: "listing", about: `${show.event_name} at ${show.venues.name}, ${show.date}` })}
              className={`${LINK} min-h-11`}
            >
              Correct or remove this listing
            </button>
          </div>
        </div>
      </article>
      <NextAtVenue show={show} />
      <LaterThatNight show={show} />
    </>
  );
}
