import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { useQuery } from "@tanstack/react-query";
import { LocateFixed, Info } from "lucide-react";
import ReactMap, { Marker, type MapRef } from "react-map-gl/maplibre";
import { Link } from "react-router-dom";
import "maplibre-gl/dist/maplibre-gl.css";
import { useToast } from "@/hooks/use-toast";
import type { Coordinates } from "@/lib/distances";
import { countShows } from "@/lib/eventFormat";
import { countHumanAction } from "@/lib/humanVisits";
import { boundsOf, mapStyle, type AreaShapes } from "@/lib/mapStyle";
import { areaCounts, areaOf, byVenue } from "@/lib/shows";
import { cn } from "@/lib/utils";
import type { EventWithVenue, Venue } from "@/types";

interface AreaMapProps {
  /** Everything on, in every neighborhood. */
  shows: EventWithVenue[];
  /** Venues with nothing on in `shows`, drawn small. */
  quietVenues: Venue[];
  areas: string[];
  /** Full neighborhood totals in a bounded preview. Venue pins still show only the preview rows. */
  previewAreaCounts?: [string, number][];
  onPickArea: (area: string) => void;
  venueId: string | null;
  onPickVenue: (id: string) => void;
  locateRequest?: number;
  onLocationSelect?: (position: Coordinates) => void;
}

/** On phones a little further north, so the button over the map's corner leaves Midtown in view. */
const NYC = { latitude: window.innerWidth < 768 ? 40.738 : 40.7235, longitude: -73.965, zoom: 11.6 };
const PHONE_ZOOM = 10.9;
const NYC_LIMITS: [number, number, number, number] = [-74.5, 40.4, -73.5, 41.05];
/** From this zoom on, every neighborhood shows its venues rather than one number. */
const VENUE_ZOOM = 13.4;

/** Names that fit beside their pins without covering another pin or name. Busier venues choose first. */
function namesThatFit(map: MapRef, venues: { id: string; name: string; lng: number; lat: number }[]): Set<string> {
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  const spots = venues
    .map((v) => ({ ...v, ...map.project([v.lng, v.lat]) }))
    .filter(({ x, y }) => x > 0 && y > 0 && x < width && y < height);
  const taken = spots.map(({ x, y }) => ({ left: x - 14, right: x + 14, top: y - 13, bottom: y + 13 }));
  const fits = new Set<string>();
  spots.forEach(({ id, name, x, y }) => {
    const box = { left: x + 15, right: x + 22 + name.length * 7.2, top: y - 10, bottom: y + 10 };
    if (box.right > width) return;
    if (taken.some((t) => box.left < t.right && box.right > t.left && box.top < t.bottom && box.bottom > t.top)) return;
    taken.push(box);
    fits.add(id);
  });
  return fits;
}

export function AreaMap({ shows, quietVenues, areas, onPickArea, venueId, onPickVenue, previewAreaCounts, locateRequest = 0, onLocationSelect }: AreaMapProps) {
  const { resolvedTheme } = useTheme();
  const { toast } = useToast();
  const mapRef = useRef<MapRef>(null);
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(NYC.zoom);
  const [named, setNamed] = useState<Set<string>>(new Set());
  const [namedAreas, setNamedAreas] = useState<Set<string>>(new Set());
  const locatedRequest = useRef(locateRequest);
  const locationSelection = useRef(onLocationSelect);
  const selectedAreas = useRef(areas);
  const skipAreaReset = useRef(false);
  useEffect(() => {
    locationSelection.current = onLocationSelect;
    selectedAreas.current = areas;
  }, [onLocationSelect, areas]);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [here, setHere] = useState<{ latitude: number; longitude: number } | null>(null);

  const { data: shapes } = useQuery({
    queryKey: ["area-shapes"],
    staleTime: Infinity,
    queryFn: async () => (await import("@/data/areas.json")).default as unknown as AreaShapes,
  });

  const venues = useMemo(() => byVenue(shows), [shows]);
  const counts = useMemo(() => new Map(previewAreaCounts ?? areaCounts(shows)), [shows, previewAreaCounts]);
  const style = useMemo(
    () => (shapes ? mapStyle(resolvedTheme === "dark" ? "dark" : "light", shapes, counts, areas) : null),
    [shapes, resolvedTheme, counts, areas],
  );

  // One number per neighborhood, in the middle of the venues it counts.
  const areaPins = useMemo(() => {
    const sums = new Map<string, { lng: number; lat: number; n: number }>();
    for (const { venue, shows } of venues) {
      const area = areaOf(shows[0]);
      if (!area) continue;
      const sum = sums.get(area) ?? { lng: 0, lat: 0, n: 0 };
      sums.set(area, { lng: sum.lng + venue.longitude, lat: sum.lat + venue.latitude, n: sum.n + 1 });
    }
    if (previewAreaCounts && shapes) return [...counts].flatMap(([area, count]) => {
      // A neighborhood without a sampled show still has a discoverable area pin, not a made-up venue pin.
      const box = boundsOf(shapes, [area]);
      return box ? [{ area, lng: (box[0] + box[2]) / 2, lat: (box[1] + box[3]) / 2, count }] : [];
    });
    return [...sums].map(([area, { lng, lat, n }]) => ({ area, lng: lng / n, lat: lat / n, count: counts.get(area) ?? 0 }));
  }, [venues, counts, previewAreaCounts, shapes]);

  const close = zoom >= VENUE_ZOOM;
  const venuePins = useMemo(() => venues.filter(({ shows }) => {
    const area = areaOf(shows[0]);
    return close || !area || areas.includes(area);
  }), [venues, close, areas]);

  const visibleAreaPins = useMemo(() => close && !previewAreaCounts ? [] : areaPins.filter(({ area }) => !areas.includes(area)), [close, areaPins, areas, previewAreaCounts]);

  const nameVenues = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const pins = venuePins.map(({ venue }) => ({ id: venue.id, name: venue.name, lng: venue.longitude, lat: venue.latitude }));
    pins.sort((a, b) => Number(b.id === venueId) - Number(a.id === venueId));
    // Neighborhood labels are optional, but all numbered pins remain. Reserve space for every
    // visible pin and give the busiest neighborhoods first choice of label space.
    const neighborhoods = [...visibleAreaPins].sort((a, b) => b.count - a.count).map(({ area, lng, lat }) => ({ id: area, name: area, lng, lat }));
    const next = namesThatFit(map, [...pins, ...neighborhoods]);
    const nextVenues = new Set(pins.filter(({ id }) => next.has(id)).map(({ id }) => id));
    const nextAreas = new Set(neighborhoods.filter(({ id }) => next.has(id)).map(({ id }) => id));
    setNamed((prev) => (prev.size === nextVenues.size && [...nextVenues].every((id) => prev.has(id)) ? prev : nextVenues));
    setNamedAreas((prev) => (prev.size === nextAreas.size && [...nextAreas].every((id) => prev.has(id)) ? prev : nextAreas));
  }, [venuePins, venueId, visibleAreaPins]);
  useEffect(() => {
    if (ready) nameVenues();
  }, [ready, nameVenues]);

  // Picking neighborhoods brings them into view; letting go shows the whole city again.
  const pickedKey = areas.join("|");
  const shownKey = useRef("");
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !shapes || shownKey.current === pickedKey) return;
    shownKey.current = pickedKey;
    // An accepted Near me request has already centered the map more precisely than the city reset.
    if (!pickedKey && skipAreaReset.current) {
      skipAreaReset.current = false;
      return;
    }
    skipAreaReset.current = false;
    const box = boundsOf(shapes, areas);
    if (box) map.fitBounds(box, { padding: 48, maxZoom: 15.5, duration: 900 });
    else map.flyTo({ center: [NYC.longitude, NYC.latitude], zoom: window.innerWidth < 768 ? PHONE_ZOOM : NYC.zoom, duration: 900 });
    // `areas` is a new array on every change of filters; its contents are what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, shapes, pickedKey]);

  const pickedVenue = [...venues.map((v) => v.venue), ...quietVenues].find((v) => v.id === venueId);
  const pickedLng = pickedVenue?.longitude;
  const pickedLat = pickedVenue?.latitude;
  useEffect(() => {
    if (!ready || pickedLng === undefined || pickedLat === undefined) return;
    const map = mapRef.current;
    map?.easeTo({ center: [pickedLng, pickedLat], zoom: Math.max(map.getZoom(), 14.5), duration: 700 });
  }, [ready, pickedLng, pickedLat]);

  const findMe = useCallback(
    (asked: boolean) => {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          const position = { latitude: coords.latitude, longitude: coords.longitude };
          setHere(position);
          if (asked) {
            mapRef.current?.flyTo({ center: [coords.longitude, coords.latitude], zoom: 14 });
            skipAreaReset.current = !!locationSelection.current && selectedAreas.current.length > 0;
            locationSelection.current?.(position);
          }
        },
        (error) => {
          if (!asked) return;
          toast({
            title: error.code === 1 ? "Location access denied" : "Couldn't find your location",
            description: error.code === 1 ? "Enable location access in your browser settings." : "Try again when your location is available.",
            variant: "destructive",
          });
        },
        { timeout: 10_000, maximumAge: 30_000 },
      );
    },
    [toast],
  );

  const centerMe = useCallback(() => {
    if (!navigator.geolocation) return;
    if (here) {
      mapRef.current?.flyTo({ center: [here.longitude, here.latitude], zoom: 14 });
      skipAreaReset.current = !!locationSelection.current && selectedAreas.current.length > 0;
      locationSelection.current?.(here);
    } else findMe(true);
  }, [here, findMe]);

  useEffect(() => {
    if (locateRequest === locatedRequest.current) return;
    locatedRequest.current = locateRequest;
    centerMe();
  }, [locateRequest, centerMe]);

  // Shows the dot straight away for visitors who already allowed it. Never asks by itself.
  useEffect(() => {
    if (!navigator.geolocation || !navigator.permissions) return;
    navigator.permissions.query({ name: "geolocation" }).then(
      ({ state }) => state === "granted" && findMe(false),
      () => {},
    );
  }, [findMe]);

  const control = "grid size-11 place-items-center border-[1.5px] border-foreground bg-background text-foreground";

  return (
    <div className="relative size-full overflow-hidden bg-background">
      {style && (
        <ReactMap
          ref={mapRef}
          initialViewState={{ ...NYC, zoom: window.innerWidth < 768 ? PHONE_ZOOM : NYC.zoom }}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
          mapStyle={style}
          attributionControl={false}
          dragRotate={false}
          pitchWithRotate={false}
          minZoom={9.5}
          maxBounds={NYC_LIMITS}
          interactiveLayerIds={["areas"]}
          // Not onLoad: that waits for the street tiles, and the neighborhoods should work without them.
          onStyleData={(e) => {
            if (ready) return;
            e.target.touchZoomRotate.disableRotation();
            setZoom(e.target.getZoom());
            setReady(true);
          }}
          onZoom={(e) => setZoom(e.viewState.zoom)}
          onMoveEnd={nameVenues}
          // Moves the site makes itself, such as going to a neighborhood, have no originalEvent.
          onMoveStart={(e) => {
            if ((e as { originalEvent?: Event }).originalEvent?.isTrusted) countHumanAction("use_map");
          }}
          onClick={(e) => {
            const area = e.features?.[0]?.properties?.name as string | undefined;
            if (area && counts.has(area) && !areas.includes(area)) onPickArea(area);
          }}
        >
          {visibleAreaPins.map(({ area, lng, lat, count }) => (
                <Marker key={area} longitude={lng} latitude={lat} anchor="left" offset={[-18, 0]} style={{ zIndex: namedAreas.has(area) ? 2 : 1 }}>
                  <button
                    type="button"
                    title={area}
                    aria-label={`${area}, ${countShows(count)}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPickArea(area);
                    }}
                    className="flex min-h-11 items-center"
                  >
                    <span className="grid min-w-9 place-items-center">
                      <span className="min-w-6 border-2 border-background bg-foreground px-1 text-center text-base font-extrabold leading-6 text-background stretch-tight md:min-w-[30px] md:px-1.5 md:text-xl md:leading-[30px]">{count}</span>
                    </span>
                    {namedAreas.has(area) && <span aria-hidden className="-ml-0.5 whitespace-nowrap border border-soft bg-background/95 px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-foreground shadow-sm md:text-xs">{area}</span>}
                  </button>
                </Marker>
              ))}
          {quietVenues.map((v) => (
            <Marker key={v.id} longitude={v.longitude} latitude={v.latitude} anchor="center" style={{ zIndex: v.id === venueId ? 3 : 0 }}>
              <button
                type="button"
                title={`${v.name}: nothing listed this night`}
                aria-label={`${v.name}, nothing listed this night`}
                aria-pressed={v.id === venueId}
                onClick={(e) => {
                  e.stopPropagation();
                  onPickVenue(v.id);
                }}
                className="relative grid size-8 place-items-center"
              >
                <span className={cn("size-3 border-2 border-foreground bg-background", v.id === venueId && "size-5 bg-accent")} />
                {v.id === venueId && (
                  <span className="absolute left-full whitespace-nowrap bg-foreground px-1 text-[13px] font-bold leading-5 text-background stretch-snug">
                    {v.name}
                  </span>
                )}
              </button>
            </Marker>
          ))}
          {venuePins.map(({ venue, shows }) => {
            const on = venue.id === venueId;
            return (
              <Marker
                key={venue.id}
                longitude={venue.longitude}
                latitude={venue.latitude}
                anchor="left"
                offset={[-18, 0]}
                style={{ zIndex: on ? 3 : named.has(venue.id) ? 2 : 1 }}
              >
                <button
                  type="button"
                  title={venue.name}
                  aria-label={`${venue.name}, ${countShows(shows.length)}`}
                  aria-pressed={on}
                  onClick={(e) => {
                    e.stopPropagation();
                    onPickVenue(venue.id);
                  }}
                  className="flex min-h-9 items-center"
                >
                  <span className="grid w-9 place-items-center">
                    <span
                      className={cn(
                        "min-w-[26px] border-2 border-background bg-foreground px-1 text-center text-base font-extrabold leading-[26px] text-background stretch-tight",
                        on && "border-[#0b0b0b] bg-accent text-accent-foreground",
                      )}
                    >
                      {shows.length}
                    </span>
                  </span>
                  {(on || named.has(venue.id)) && (
                    <span
                      className={cn(
                        "-ml-0.5 whitespace-nowrap bg-background px-1 text-[13px] font-bold leading-5 text-foreground stretch-snug",
                        on && "bg-foreground text-background",
                      )}
                    >
                      {venue.name}
                    </span>
                  )}
                </button>
              </Marker>
            );
          })}
          {here && (
            <Marker latitude={here.latitude} longitude={here.longitude} anchor="center">
              <div data-testid="user-location-marker" className="relative grid place-items-center" title="You are here">
                <div className="absolute size-10 animate-pulse-ring rounded-full bg-[#4285F4]/20 motion-reduce:animate-none" />
                <div className="relative size-3.5 rounded-full border-[2.5px] border-white bg-[#4285F4] shadow" />
              </div>
            </Marker>
          )}
        </ReactMap>
      )}

      <div className="absolute bottom-3 right-3 z-[4] grid gap-1.5">
        {navigator.geolocation && (
          <button
            type="button"
            aria-label="Center on my location"
            onClick={centerMe}
            className={control}
          >
            <LocateFixed className="size-5" aria-hidden />
          </button>
        )}
        <button type="button" aria-label="About this map" aria-expanded={creditsOpen} onClick={() => setCreditsOpen((o) => !o)} className={control}>
          <Info className="size-5" aria-hidden />
        </button>
      </div>
      {creditsOpen && (
        <div className="absolute bottom-3 right-16 z-[5] w-64 space-y-1.5 border-2 border-foreground bg-background p-3.5 text-sm">
          <Credit before="Map data ©" href="https://www.openstreetmap.org/copyright" after="contributors">OpenStreetMap</Credit>
          <Credit before="Map design ©" href="https://www.openmaptiles.org/">OpenMapTiles</Credit>
          <Credit before="Tiles by" href="https://openfreemap.org">OpenFreeMap</Credit>
          <p>
            Venue locations from{" "}
            <a href="https://docs.overturemaps.org/attribution" target="_blank" rel="noopener noreferrer" className="underline">
              Overture Maps
            </a>
            , © 2024 Foursquare Labs, Inc., and NYC Open Data
          </p>
          <p>Neighborhoods follow the New York City Department of City Planning's 2020 boundaries.</p>
          <p>
            <Link to="/?contact=listing" onClick={() => setCreditsOpen(false)} className="underline">
              Correct or remove a listing
            </Link>
          </p>
          <p>
            <Link to="/privacy" className="underline">
              Privacy policy
            </Link>
          </p>
        </div>
      )}
    </div>
  );
}

function Credit({ before, href, after, children }: { before: string; href: string; after?: string; children: string }) {
  return (
    <p>
      {before}{" "}
      <a href={href} target="_blank" rel="noopener noreferrer" className="underline">
        {children}
      </a>{" "}
      {after}
    </p>
  );
}
