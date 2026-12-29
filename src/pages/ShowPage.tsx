import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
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
import { dayLabel, formatTime, knownPrice, longDay, priceConfidence, priceLabel, timesLabel, type Confidence } from "@/lib/eventFormat";
import { countHumanAction } from "@/lib/humanVisits";
import { areaOf, genreLabel, placeOf, typeLabel } from "@/lib/shows";
import { button, H1, H2, LINK } from "@/lib/ui";
import { directionsUrl, venuePath } from "@/lib/utils";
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

function Listen({ showId }: { showId: string }) {
  const { data: performers = [] } = usePerformers(showId);
  if (!performers.length) return null;
  return (
    <>
      <dt className="text-muted-foreground">Listen</dt>
      <dd className="space-y-2">
        {performers.map((p) => (
          <p key={p.id}>
            {p.name}:{" "}
            {performerLinks(p).map(({ label, url }, i) => (
              <span key={label}>
                {i > 0 && ", "}
                <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => countHumanAction("listen")} className={LINK}>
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
          <ShowRow key={e.id} show={e} />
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

  const [clock, half] = (formatTime(show.time_start) ?? "").split(" ");
  const time = timesLabel(show);
  const until = formatTime(show.time_end);
  const saved = isSaved(show.id);
  const genre = genreLabel(show);
  const type = typeLabel(show);
  const listing = show.source_url ?? show.venues.website_url;
  const term = "text-muted-foreground";

  return (
    <>
      <article className="px-4 pb-7 pt-[18px] md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-7 md:px-7 md:pb-10 md:pt-8 xl:gap-12">
        <p
          aria-hidden
          className="mb-[22px] flex items-baseline gap-2.5 text-[112px] font-extrabold leading-[.8] tracking-[-.02em] stretch-narrow md:mb-0 md:block md:text-[clamp(120px,21vw,310px)]"
        >
          {clock || dayLabel(show.date).slice(0, 3)}
          <span className="text-[34px] tracking-normal md:mt-[.25em] md:block md:text-[.26em] md:leading-none">
            {half ?? dayLabel(show.date).slice(5)}
          </span>
        </p>
        <div className="min-w-0">
          <h1 className={H1}>
            {show.price_type === "free" ? <mark className="box-decoration-clone bg-accent px-[.08em] text-accent-foreground">{show.event_name}</mark> : show.event_name}
          </h1>
          {show.artist_name && show.artist_name !== show.event_name && <p className="pt-3 text-xl font-bold">{show.artist_name}</p>}
          <dl className="grid grid-cols-[78px_1fr] gap-x-3 gap-y-2.5 py-[26px] text-[17px] md:grid-cols-[110px_1fr] md:gap-x-4 md:gap-y-3 md:text-lg">
            <dt className={term}>When</dt>
            <dd>
              {longDay(show.date)}
              {time ? ` at ${time}` : ". Start time not listed"}
              {time && until && ` until ${until}`}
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
                <dd>{genre}</dd>
              </>
            )}
            {type && (
              <>
                <dt className={term}>Type</dt>
                <dd>{type}</dd>
              </>
            )}
            <Listen showId={show.id} />
          </dl>
          <div className="flex flex-wrap gap-2">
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
          <div className="flex flex-wrap items-center gap-2 pt-[22px]">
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
      <LaterThatNight show={show} />
    </>
  );
}
