import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import spotifyGreen from "@/assets/spotify-green.svg";
import spotifyWhite from "@/assets/spotify-white.svg";
import { GenreSwatch } from "@/components/GenreSwatch";
import { Highlight } from "@/components/Highlight";
import { LoadError } from "@/components/LoadError";
import { ConfidenceBars } from "@/components/Price";
import { ShowRow } from "@/components/ShowRow";
import { Skeleton } from "@/components/Skeleton";
import { VenueMap } from "@/components/VenueMap";
import { useEventAnalytics } from "@/hooks/useEventAnalytics";
import { eventTitle } from "@api/_lib/seo";
import { usePageTitle } from "@/hooks/usePageTitle";
import { performerLinks, usePerformers } from "@/hooks/usePerformers";
import { useShow, useShows, useVenue } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { useToast } from "@/hooks/use-toast";
import { dayLabel, formatTime, knownPrice, longDay, priceConfidence, priceLabel, timesLabel, type Confidence } from "@/lib/eventFormat";
import { genreLook } from "@/lib/genreLook";
import { countHumanAction } from "@/lib/humanVisits";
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
        {price === "Free" ? (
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
function SpotifyLink({ name, url, isSearch }: { name: string; url: string; isSearch: boolean }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={isSearch ? `Search for ${name} on Spotify` : `${name} on Spotify`}
      onClick={() => countHumanAction("listen")}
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
                    <a key={label} href={url} target="_blank" rel="noopener noreferrer" onClick={() => countHumanAction("listen")} className={`${LINK} py-1.5 text-base`}>
                      {label}
                    </a>
                  ))}
                </span>
              )}
            </div>
            {spotify && <SpotifyLink name={name} url={spotify.url} isSearch={spotify.label === "Search Spotify"} />}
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
        <Link to={venuePath(show.venues)} onClick={() => countHumanAction("open_venue")} className={`${LINK} flex-none`}>
          All shows
        </Link>
      </div>
      <ul>
        {next.map((e) => (
          <ShowRow key={e.id} show={e} dated hideVenue colored />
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
    countHumanAction(v === "up" ? "vote_right" : "vote_wrong");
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
          <ShowRow key={e.id} show={e} colored />
        ))}
      </ul>
    </section>
  );
}

export default function ShowPage() {
  const { eventId = "" } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { isSaved, toggleSaved, openSheet, rememberOpened } = useSite();
  const { trackView, trackSourceClick } = useEventAnalytics();
  const { data: show, isPending, isError, refetch } = useShow(eventId);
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
  const term = "text-muted-foreground";

  return (
    <>
      {/* On a computer the time and the map share the left column. On a phone everything is one column, in this order. */}
      <article className="grid gap-7 px-4 pb-7 pt-[18px] md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:grid-rows-[auto_1fr_auto_auto] md:gap-x-7 md:px-7 md:pb-10 md:pt-8 xl:gap-x-14">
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
            <h1 className={cn(H1, "min-w-0 flex-1 [overflow-wrap:anywhere] md:text-[clamp(44px,4.8vw,72px)]")}>
              {show.price_type === "free" ? <mark className="box-decoration-clone bg-accent px-[.08em] text-accent-foreground">{show.event_name}</mark> : show.event_name}
            </h1>
            <img src={look.picture} alt="" className="hidden h-[246px] w-[200px] flex-none object-cover lg:block" />
          </div>
          {show.artist_name && show.artist_name !== show.event_name && <p className="pt-3 text-xl font-bold">{show.artist_name}</p>}
          <dl className="grid grid-cols-[78px_1fr] gap-x-3 gap-y-2.5 py-[26px] text-[17px] md:grid-cols-[110px_1fr] md:gap-x-4 md:gap-y-3 md:text-lg">
            <dt className={term}>When</dt>
            <dd>
              {longDay(show.date)}
              {time ? ` at ${time}` : ". Start time not listed"}
              {time && until && ` until ${until}`}
            </dd>
            <dt className={term}>Where</dt>
            <dd>
              <Link to={venuePath(show.venues)} onClick={() => countHumanAction("open_venue")} className={LINK}>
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
          <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap">
            {listing && (
              <a
                href={listing}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  void trackSourceClick(show.id);
                  countHumanAction("open_tickets");
                }}
                className={button("solid")}
              >
                Venue listing
              </a>
            )}
            <button type="button" aria-pressed={saved} onClick={() => toggleSaved(show)} className={button()}>
              {saved ? "Saved" : "Save"}
            </button>
            <button type="button" onClick={() => openSheet({ name: "share", show })} className={button()}>
              Share
            </button>
            <a
              href={directionsUrl(show.venues)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => countHumanAction("get_directions")}
              className={button()}
            >
              Directions
            </a>
          </div>
        </div>
        <VenueMap venue={show.venues} color={look.color} on={look.on} className="md:col-start-1 md:row-span-3 md:row-start-2" />
        <Listen showId={show.id} className="min-w-0 md:col-start-2" />
        <div className="flex flex-wrap items-center gap-2 md:col-start-2">
          <Vote key={show.id} showId={show.id} />
          <button
            type="button"
            onClick={() => openSheet({ name: "listing", about: `${show.event_name} at ${show.venues.name}, ${show.date}` })}
            className={`${LINK} min-h-11`}
          >
            Correct or remove this listing
          </button>
        </div>
      </article>
      <NextAtVenue show={show} />
      <LaterThatNight show={show} />
    </>
  );
}
