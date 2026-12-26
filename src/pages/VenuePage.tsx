import { useParams } from "react-router-dom";
import { LoadError } from "@/components/LoadError";
import { PageHead } from "@/components/PageHead";
import { ShowRow } from "@/components/ShowRow";
import { Skeleton } from "@/components/Skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useVenue } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { areaName } from "@/lib/areas";
import { button, H2, LINK } from "@/lib/ui";
import { directionsUrl } from "@/lib/utils";
import NotFound from "@/pages/NotFound";

export default function VenuePage() {
  const { venueId = "" } = useParams();
  const { openSheet } = useSite();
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

  const { venue, shows } = data;
  const address = venue.address.replace(/, USA$/, "");
  return (
    <>
      <PageHead title={venue.name} lead={venue.neighborhood ? [`${address}.`, `${areaName(venue.neighborhood)}.`] : [address]}>
        <div className="flex flex-wrap gap-2 max-md:pt-4">
          <a href={directionsUrl(venue)} target="_blank" rel="noopener noreferrer" className={button("solid")}>
            Directions
          </a>
          {venue.website_url && (
            <a href={venue.website_url} target="_blank" rel="noopener noreferrer" className={button()}>
              Venue site
            </a>
          )}
        </div>
      </PageHead>
      <section aria-label="Shows" className="max-w-[1240px] px-4 pb-9 md:px-7 md:pb-12">
        <h2 className={`${H2} pb-[18px] pt-3`}>
          {shows.length ? `${shows.length} upcoming ${shows.length === 1 ? "show" : "shows"}` : "Nothing listed right now"}
        </h2>
        <ul>
          {shows.map((e) => (
            <ShowRow key={e.id} show={e} dated hideVenue />
          ))}
        </ul>
        <button type="button" onClick={() => openSheet({ name: "listing", about: venue.name })} className={`${LINK} mt-6 min-h-11`}>
          Correct or remove this listing
        </button>
      </section>
    </>
  );
}
