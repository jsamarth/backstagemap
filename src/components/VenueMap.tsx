import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import ReactMap, { Marker } from "react-map-gl/maplibre";
import { Link } from "react-router-dom";
import "maplibre-gl/dist/maplibre-gl.css";
import { countHumanAction } from "@/lib/humanVisits";
import { mapStyle, type AreaShapes } from "@/lib/mapStyle";
import { LINK } from "@/lib/ui";
import { cn, directionsUrl, venuePath } from "@/lib/utils";
import type { Venue } from "@/types";

interface VenueMapProps {
  venue: Venue;
  /** The pin's color, and the text on it. */
  color: string;
  on: string;
  className?: string;
}

const NO_COUNTS = new Map<string, number>();
const NO_AREAS: string[] = [];

/** The streets around one venue. It doesn't move, so it never catches a scroll: pressing it opens the real map. */
export function VenueMap({ venue, color, on, className }: VenueMapProps) {
  const { resolvedTheme } = useTheme();
  const { data: shapes } = useQuery({
    queryKey: ["area-shapes"],
    staleTime: Infinity,
    queryFn: async () => (await import("@/data/areas.json")).default as unknown as AreaShapes,
  });
  const style = useMemo(
    () => (shapes ? mapStyle(resolvedTheme === "dark" ? "dark" : "light", shapes, NO_COUNTS, NO_AREAS) : null),
    [shapes, resolvedTheme],
  );
  const { longitude, latitude } = venue;

  return (
    <section aria-label={`Where ${venue.name} is`} className={cn("flex min-w-0 flex-col", className)}>
      <div className="relative h-[250px] overflow-hidden bg-soft md:h-auto md:max-h-[760px] md:min-h-[360px] md:flex-1">
        {style && (
          <ReactMap
            key={venue.id}
            initialViewState={{ longitude, latitude, zoom: 15.2 }}
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
            mapStyle={style}
            interactive={false}
            attributionControl={false}
            // MapLibre ignores the first size change after it starts, which is when "Next at" can appear.
            onLoad={(e) => e.target.resize()}
          >
            <Marker longitude={longitude} latitude={latitude} anchor="bottom">
              <svg width="44" height="56" viewBox="0 0 44 56" aria-hidden className="block">
                <path d="M22 54S42 34 42 21A20 20 0 0 0 2 21C2 34 22 54 22 54Z" fill={color} stroke="#fff" strokeWidth="3" />
                <circle cx="22" cy="21" r="7" fill="#fff" />
              </svg>
            </Marker>
            <Marker longitude={longitude} latitude={latitude} anchor="top" offset={[0, 8]}>
              <span className="block whitespace-nowrap px-3 py-1.5 text-base font-bold" style={{ background: color, color: on }}>
                {venue.name}
              </span>
            </Marker>
          </ReactMap>
        )}
        <Link
          to={`${venuePath(venue)}?map=1`}
          aria-label={`Open ${venue.name} on the map`}
          onClick={() => countHumanAction("open_venue")}
          className="absolute inset-0 z-[2]"
        />
        <p className="absolute bottom-0 right-0 z-[3] bg-background px-2 py-0.5 text-[11px] text-muted-foreground">
          ©{" "}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
            OpenStreetMap
          </a>
          ,{" "}
          <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener noreferrer">
            OpenMapTiles
          </a>
          ,{" "}
          <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">
            OpenFreeMap
          </a>
        </p>
      </div>
      <p className="flex items-baseline justify-between gap-4 pt-3">
        <span>{venue.address.replace(/, USA$/, "")}</span>
        <a href={directionsUrl(venue)} target="_blank" rel="noopener noreferrer" onClick={() => countHumanAction("get_directions")} className={LINK}>
          Directions
        </a>
      </p>
    </section>
  );
}
