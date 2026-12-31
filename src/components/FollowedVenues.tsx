import { Link } from "react-router-dom";
import { ShowRow } from "@/components/ShowRow";
import { useFollows } from "@/hooks/useFollows";
import { useVenuesById } from "@/hooks/useShows";
import { sortEvents } from "@/lib/eventFormat";
import { countHumanAction } from "@/lib/humanVisits";
import { LINK } from "@/lib/ui";
import { venuePath } from "@/lib/utils";

const MOST = 5;

/** The next show at each venue the visitor follows, soonest first. Nothing for someone who follows none. */
export function FollowedVenues() {
  const follows = useFollows();
  const answers = useVenuesById(follows.map((v) => v.id));
  // All at once, so the list doesn't jump as each answer comes in. One that fails doesn't hold up the others.
  if (!follows.length || answers.some((a) => a.isLoading)) return null;
  const next = sortEvents(answers.flatMap((a) => a.data?.shows.slice(0, 1) ?? []));
  const quiet = follows.filter((_, i) => answers[i].data?.shows.length === 0);
  if (!next.length && !quiet.length) return null;
  return (
    <section aria-labelledby="followed" className="mb-7 border-y border-soft bg-muted/60 px-3 pb-2 pt-3">
      <h3 id="followed" className="mb-2 text-lg font-bold">Venues you follow</h3>
      {next.length > 0 && <ul>{next.slice(0, MOST).map((e) => <ShowRow key={e.id} show={e} narrow dated />)}</ul>}
      {quiet.length > 0 && (
        <p className="border-t border-soft py-2 text-sm text-muted-foreground">
          Nothing listed this week:{" "}
          {quiet.map((venue, i) => (
            <span key={venue.id}>
              {i > 0 && ", "}
              <Link to={venuePath(venue)} onClick={() => countHumanAction("open_venue", { venue_id: venue.id })} className={LINK}>{venue.name}</Link>
            </span>
          ))}
        </p>
      )}
      <Link to="/saved" className={`${LINK} inline-flex min-h-11 items-center text-sm`}>All venues you follow</Link>
    </section>
  );
}
