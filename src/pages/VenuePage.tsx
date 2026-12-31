import { Link, useParams } from "react-router-dom";
import { byEvent } from "@api/_lib/eventDates";
import { FollowButton } from "@/components/FollowButton";
import { LoadError } from "@/components/LoadError";
import { PageHead } from "@/components/PageHead";
import { SignInPrompt } from "@/components/SignInPrompt";
import { useAccount } from "@/hooks/useAccount";
import { SIGN_IN_ON } from "@/lib/account";
import { ShowRow } from "@/components/ShowRow";
import { Skeleton } from "@/components/Skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useVenue } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { areaName } from "@/lib/areas";
import { button, H2, LINK } from "@/lib/ui";
import { countHumanAction } from "@/lib/humanVisits";
import { directionsUrl } from "@/lib/utils";
import NotFound from "@/pages/NotFound";

export default function VenuePage() {
  const { venueId = "" } = useParams();
  const { openSheet } = useSite();
  const account = useAccount();
  const preview = SIGN_IN_ON && account === null;
  const { data, isPending, isError, refetch } = useVenue(venueId);
  usePageTitle(data ? `${data.venue.name}: live music and shows` : undefined);

  if (isError) return <LoadError onRetry={() => void refetch()} />;
  if (data === null) return <NotFound />;
  if (isPending) {
    return (
      <div className="px-4 pt-6 md:px-7">
        <Skeleton shows={5} />
      </div>
    );
  }

  const { venue } = data;
  const events = byEvent(data.shows);
  const address = venue.address.replace(/, USA$/, "");
  return (
    <>
      <PageHead title={venue.name} lead={venue.neighborhood ? [`${address}.`, `${areaName(venue.neighborhood)}.`] : [address]}>
        <div className="flex flex-wrap gap-2 max-md:pt-4">
          <a href={directionsUrl(venue)} onClick={() => countHumanAction("get_directions", { venue_id: venue.id, area: venue.neighborhood ?? undefined })} target="_blank" rel="noopener noreferrer" className={button("solid")}>
            Directions
          </a>
          {venue.website_url && (
            <a href={venue.website_url} onClick={() => countHumanAction("open_venue_listing", { venue_id: venue.id, area: venue.neighborhood ?? undefined, link_kind: "venue_site" })} target="_blank" rel="noopener noreferrer" className={button()}>
              Venue site
            </a>
          )}
          <FollowButton venue={venue} />
        </div>
      </PageHead>
      <section aria-label="Shows" className="max-w-[1240px] px-4 pb-9 md:px-7 md:pb-12">
        <h2 className={`${H2} pb-[18px] pt-3`}>
          {events.length ? `${events.length} upcoming ${events.length === 1 ? "show" : "shows"}${preview ? " in this preview" : ""}` : "Nothing listed right now"}
        </h2>
        <ul>
          {events.map((dates) => (
            <ShowRow key={dates[0].id} show={dates[0]} dates={dates} dated hideVenue />
          ))}
        </ul>
        {preview && <div className="border-t pt-6"><SignInPrompt title="Unlock this venue's full lineup" /></div>}
        <Link to="/venues" className={`${LINK} mr-6 mt-6 inline-flex min-h-11 items-center`}>
          All venues
        </Link>
        <button type="button" onClick={() => openSheet({ name: "listing", about: venue.name })} className={`${LINK} mt-6 min-h-11`}>
          Correct or remove this listing
        </button>
      </section>
    </>
  );
}
