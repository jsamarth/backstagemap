import { useEffect, useMemo, useState } from "react";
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
import { useEventDates, useShow, useShows } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { useToast } from "@/hooks/use-toast";
import { downloadCalendarEvent } from "@/lib/calendar";
import { formatTime, knownPrice, longDay, priceConfidence, priceLabel, timesLabel, type Confidence } from "@/lib/eventFormat";
import { countHumanAction, countSight, listingAnalytics, showAnalytics } from "@/lib/humanVisits";
import { areaOf, genreLabel, placeOf, typeLabel } from "@/lib/shows";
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

function Listen({ showId, term }: { showId: string; term: string }) {
  const { data: performers = [] } = usePerformers(showId);
  if (!performers.length) return null;
  return (
    <>
      <dt className={term}>Listen</dt>
      <dd className="space-y-2">
        {performers.map((p) => (
          <p key={p.id}>
            {p.name}:{" "}
            {performerLinks(p).map(({ label, url }, i) => (
              <span key={label}>
                {i > 0 && ", "}
                <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => countHumanAction("listen", { event_id: showId })} className={LINK}>
                  {label}
                </a>
              </span>
            ))}
          </p>
        ))}
      </dd>
    </>
  );
}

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
        <div className="grid items-start gap-6 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:gap-x-9 md:gap-y-4 xl:gap-x-14">
          <header className="min-w-0 md:col-start-1 md:row-start-1">
            <p className="mb-3 text-xs font-bold uppercase tracking-[.18em] text-muted-foreground">{placeOf(show)} · Gig guide</p>
            <h1 className={cn(H1, "text-[clamp(42px,5.7vw,80px)] [overflow-wrap:anywhere]")}>
              {isActuallyFree(show) ? <mark className="box-decoration-clone bg-accent px-[.08em] text-accent-foreground">{show.event_name}</mark> : show.event_name}
            </h1>
            {show.artist_name && show.artist_name !== show.event_name && <p className="pt-3 text-lg font-semibold">{show.artist_name}</p>}
          </header>
          <dl className="grid grid-cols-[70px_minmax(0,1fr)] items-baseline gap-x-3 gap-y-3 border-y border-soft bg-muted/60 px-4 py-5 text-base md:col-start-2 md:row-span-2 md:row-start-1 md:grid-cols-[85px_minmax(0,1fr)] md:gap-x-4 md:gap-y-4 md:px-5 md:py-6 md:text-[17px] [overflow-wrap:anywhere]">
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
                <dd>{genre}</dd>
              </>
            )}
            {type && (
              <>
                <dt className={term}>Type</dt>
                <dd>{type}</dd>
              </>
            )}
            <Listen showId={show.id} term={term} />
          </dl>
          <div className="md:col-start-1 md:row-start-2">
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
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-soft pt-4 text-sm text-muted-foreground">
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
        </div>
      </article>
      <LaterThatNight show={show} />
    </>
  );
}
