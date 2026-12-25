import type { StyleSpecification } from "maplibre-gl";

// Free vector tiles with no key, drawn here in the site's own black, white and yellow.
const TILES = "https://tiles.openfreemap.org/planet";
const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

const COLORS = {
  light: { ground: "#ffffff", ink: "#0b0b0b", land: "#e6e6e6", heat: ["#c4c4c4", "#9c9c9c", "#6e6e6e"] },
  dark: { ground: "#0d0d0d", ink: "#f4f4f1", land: "#232322", heat: ["#3f3f3c", "#62625e", "#8a8a85"] },
};
const YELLOW = "#ffe500";

export type Theme = keyof typeof COLORS;
export type AreaShapes = GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, { name: string }>;

const picked = (areas: string[]) => ["in", ["get", "name"], ["literal", areas]] as never;
const roads = (...classes: string[]) => ["match", ["get", "class"], classes, true, false] as never;
/** Line width that grows as the map zooms in from the first zoom to the second. */
const widen = (from: number, thin: number, to: number, thick: number) =>
  ["interpolate", ["exponential", 1.5], ["zoom"], from, thin, to, thick] as never;

/**
 * Neighborhoods as flat shapes, darker where there are more shows and yellow when picked. Streets
 * and their names appear as the map zooms in.
 */
export function mapStyle(theme: Theme, shapes: AreaShapes, counts: Map<string, number>, pickedAreas: string[]): StyleSpecification {
  const c = COLORS[theme];
  const shade = [...counts].flatMap(([area, n]) => [area, c.heat[n > 4 ? 2 : n > 1 ? 1 : 0]]);
  const fill = shade.length ? ["match", ["get", "name"], ...shade, c.land] : c.land;
  const label = { "text-font": ["Noto Sans Regular"], "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]] };

  return {
    version: 8,
    glyphs: GLYPHS,
    sources: {
      areas: { type: "geojson", data: shapes },
      streets: { type: "vector", url: TILES },
    },
    layers: [
      { id: "ground", type: "background", paint: { "background-color": c.ground } },
      {
        id: "areas",
        type: "fill",
        source: "areas",
        paint: { "fill-color": ["case", picked(pickedAreas), YELLOW, fill] as never, "fill-antialias": false },
      },
      {
        id: "small-streets",
        type: "line",
        source: "streets",
        "source-layer": "transportation",
        minzoom: 13,
        filter: roads("minor"),
        paint: { "line-color": c.ground, "line-width": widen(13, 0.6, 18, 12), "line-opacity": 0.75 },
      },
      {
        id: "big-streets",
        type: "line",
        source: "streets",
        "source-layer": "transportation",
        minzoom: 11.5,
        filter: roads("motorway", "trunk", "primary", "secondary", "tertiary"),
        paint: { "line-color": c.ground, "line-width": widen(11.5, 0.6, 18, 20) },
      },
      {
        id: "area-borders",
        type: "line",
        source: "areas",
        paint: { "line-color": c.ground, "line-width": widen(10, 1.2, 16, 4) },
      },
      {
        id: "street-names",
        type: "symbol",
        source: "streets",
        "source-layer": "transportation_name",
        minzoom: 14,
        filter: roads("primary", "secondary", "tertiary", "minor"),
        layout: { ...label, "symbol-placement": "line", "text-size": 11 } as never,
        paint: { "text-color": c.ink, "text-halo-color": c.ground, "text-halo-width": 1.5 },
      },
    ],
  };
}

type Box = [west: number, south: number, east: number, north: number];

/** The box around the named areas, or null when none of them has a shape. */
export function boundsOf(shapes: AreaShapes, areas: string[]): Box | null {
  let box: Box | null = null;
  const visit = (coordinates: unknown): void => {
    if (!Array.isArray(coordinates)) return;
    if (typeof coordinates[0] !== "number") return coordinates.forEach(visit);
    const [x, y] = coordinates as number[];
    box = box ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)] : [x, y, x, y];
  };
  for (const f of shapes.features) if (areas.includes(f.properties.name)) visit(f.geometry.coordinates);
  return box;
}
