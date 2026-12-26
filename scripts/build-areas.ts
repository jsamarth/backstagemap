/**
 * Builds src/data/areas.json, the neighborhood shapes the map draws, from the same city boundaries
 * the scraper uses to place venues (src/trigger/lib/geo.ts). Areas that share a name on the site,
 * such as Bushwick (West) and Bushwick (East), become one shape.
 *
 * Run it again only when the boundaries or the names in api/_lib/neighborhoods.ts change:
 *   bun run scripts/build-areas.ts
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { NEIGHBORHOODS } from "../api/_lib/neighborhoods";
import { areaName } from "../src/lib/areas";
import { toSlug } from "../src/trigger/lib/geo";

type Shapes = { type: "FeatureCollection"; features: { properties: Record<string, string>; geometry: object }[] };
const read = (file: string): Shapes => JSON.parse(readFileSync(file, "utf8"));

const named = new Set(Object.values(NEIGHBORHOODS).flatMap((names) => Object.keys(names)));

const nyc = read("src/trigger/lib/nta.geojson.json").features.map(({ properties, geometry }) => {
  const key = toSlug(properties.ntaname);
  // Parks, cemeteries and airports have shapes but no venues. They are drawn plain.
  return { type: "Feature", properties: { name: named.has(key) ? areaName(key) : "" }, geometry };
});
const jerseyCity = read("src/trigger/lib/jc.geojson.json").features.map(({ properties, geometry }) => ({
  type: "Feature",
  properties: { name: areaName(toSlug(properties.neighborho)) },
  geometry,
}));

const dir = mkdtempSync(path.join(tmpdir(), "areas-"));
const input = path.join(dir, "in.json");
const output = path.join(dir, "out.json");
writeFileSync(input, JSON.stringify({ type: "FeatureCollection", features: [...nyc, ...jerseyCity] }));
// Simplifies shared borders together, so neighbors never overlap or leave gaps.
execFileSync(
  "bunx",
  ["mapshaper@0.6.113", "-i", input, "snap", "-dissolve", "fields=name", "-simplify", "12%", "keep-shapes", "-o", output, "format=geojson", "precision=0.0001"],
  { stdio: "inherit" },
);

type Ring = [lng: number, lat: number][];
/** In square meters, near New York. */
const size = (ring: Ring) =>
  Math.abs(ring.reduce((sum, [x, y], i) => sum + x * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * y, 0) / 2) *
  84_300 *
  111_000;

// Drops specks, such as the scrap of the Williamsburg shore that the city's file counts as East
// Village. Each one would stretch the view when its neighborhood is picked.
const areas = read(output);
for (const { geometry } of areas.features) {
  const shape = geometry as { type: string; coordinates: Ring[][] };
  if (shape.type !== "MultiPolygon") continue;
  const largest = Math.max(...shape.coordinates.map(([outer]) => size(outer)));
  shape.coordinates = shape.coordinates.filter(([outer]) => size(outer) >= Math.min(10_000, largest));
}
writeFileSync("src/data/areas.json", JSON.stringify(areas));
