// One bounded preview policy shared by the server, sample site and SEO lists.
import { areaOf, isAt, matches, NO_FILTERS, searchShows, STYLES, stylesOf, type Filters, type TimeOfDay } from "./discoveryFilters.js";
import { NEIGHBORHOODS } from "./neighborhoods.js";
import { eventTypeFrom, genresIn, isListed } from "./listingFacts.js";
import { fallbackGenres } from "./musicVenues.js";
import { hasEnded, nightOrder } from "./nights.js";
import { addDays } from "./scrapeRules.js";
import type { EventWithVenue } from "../../src/types/index.js";

export const PREVIEW_NIGHTS = 6;
export const SHOWS_PER_PREVIEW_NIGHT = 3;
export type GateVariant = "control" | "preview";

export interface PreviewOptions {
  filters?: Filters;
  time?: TimeOfDay | null;
  /** A private free-text query. Passed in a POST body, never in a URL or in telemetry. */
  search?: string;
  venueId?: string;
  variant?: GateVariant;
}

export interface PreviewResult {
  shows: EventWithVenue[];
  /** Full counts of shows matching all selected criteria on each requested preview night. */
  counts: Record<string, number>;
  /** Counts by area after applying styles/prices/time/search, but before applying selected areas. */
  areaCounts: Record<string, [area: string, count: number][]>;
  /** Available filters across the requested date range, independent of the actual sample. */
  areas: string[];
  styles: Filters["styles"];
}

export const EMPTY_PREVIEW: PreviewResult = { shows: [], counts: {}, areaCounts: {}, areas: [], styles: [] };

export function previewLastNight(tonight: string, variant: GateVariant = "preview") {
  return addDays(tonight, variant === "control" ? 0 : PREVIEW_NIGHTS);
}

/** The same stable order regardless of which request or surface discovered these shows. Prefer
 * a time and an explicit price, then name and ID. Never invent either field to pad previews. */
export function previewOrder<T extends { id: string; date: string; time_start?: string | null; price_type?: string | null; event_name?: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) =>
    a.date.localeCompare(b.date) ||
    Number(!a.time_start) - Number(!b.time_start) ||
    Number(!a.price_type) - Number(!b.price_type) ||
    nightOrder(a.time_start ?? "99").localeCompare(nightOrder(b.time_start ?? "99")) ||
    (a.event_name ?? "").localeCompare(b.event_name ?? "") ||
    a.id.localeCompare(b.id),
  );
}

/** Cap all public future bulk listings, not event-detail URLs. Accept only the next six nights. */
export function capPreviewRows<T extends { id: string; date: string; time_start?: string | null; price_type?: string | null; event_name?: string }>(
  rows: T[], tonight: string, variant: GateVariant = "preview",
): T[] {
  const seen = new Map<string, number>();
  return previewOrder(rows).filter((row) => {
    if (row.date <= tonight) return true;
    if (row.date > previewLastNight(tonight, variant)) return false;
    const n = seen.get(row.date) ?? 0;
    if (n >= SHOWS_PER_PREVIEW_NIGHT) return false;
    seen.set(row.date, n + 1);
    return true;
  }).sort((a,b) => a.date.localeCompare(b.date) || nightOrder(a.time_start ?? "99").localeCompare(nightOrder(b.time_start ?? "99")) || a.id.localeCompare(b.id));
}

export function normalizeDiscoveryShow(e: EventWithVenue): EventWithVenue {
  if (e.genres) return e;
  const named = genresIn(e.event_name, e.artist_name);
  return {
    ...e,
    event_type: eventTypeFrom(e.event_type, e.event_name),
    genres: named.length ? named : fallbackGenres(e.venues.name),
  };
}

const allAreas = [...new Set(Object.values(NEIGHBORHOODS).flatMap((names) => Object.values(names)))];
/** Restrict public query options to the UI's own recognized values. Ignore malformed/unknown choices;
 * no pagination, offsets or client-selected limits can turn a preview into a full calendar. */
export function parsePreviewOptions(raw: unknown): PreviewOptions {
  const options = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const f = (options.filters && typeof options.filters === "object" ? options.filters : {}) as Record<string, unknown>;
  const known = <T extends string>(chosen: unknown, allowed: readonly T[]) =>
    Array.isArray(chosen) ? allowed.filter((v) => chosen.includes(v)) : [];
  const filters: Filters = {
    styles: known(f.styles, STYLES.map((s) => s.key)),
    prices: known(f.prices, ["free", "paid"] as const),
    areas: known(f.areas, allAreas),
  };
  return {
    filters,
    time: options.time === "afternoon" || options.time === "evening" || options.time === "late_night" ? options.time : null,
    ...(typeof options.search === "string" ? { search: options.search.trim().slice(0, 120) } : {}),
    ...(typeof options.venueId === "string" && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(options.venueId) ? { venueId: options.venueId } : {}),
    variant: options.variant === "control" ? "control" : "preview",
  };
}

/** On each future day expose only the selected sample; report actual filtered counts separately.
 * Include all matching shows up to tonight. Hidden, expired and venue-less rows never count. */
export function buildPreview(
  rows: EventWithVenue[], tonight: string, from: string, to: string | null,
  options: PreviewOptions = {}, now = new Date(),
): PreviewResult {
  const filters = options.filters ?? NO_FILTERS;
  const last = previewLastNight(tonight, options.variant);
  const inRange = rows.filter((e) => e.venues && e.date >= from && e.date <= last && (!to || e.date <= to) && isListed(e) && !hasEnded(e, now))
    .map(normalizeDiscoveryShow);
  const searchResult = options.search === undefined ? inRange : searchShows(inRange, options.search);
  const possible = searchResult.filter((e) => !options.venueId || e.venue_id === options.venueId);
  const relevant = possible.filter((e) => matches(e, { ...filters, areas: [] }) && (!options.time || isAt(e, options.time)));
  const matching = relevant.filter((e) => !filters.areas.length || filters.areas.includes(areaOf(e) ?? ""));
  const counts: PreviewResult["counts"] = {};
  const byArea: Record<string, Map<string, number>> = {};
  for (const e of matching) counts[e.date] = (counts[e.date] ?? 0) + 1;
  for (const e of relevant) {
    const area = areaOf(e);
    if (!area) continue;
    const areas = (byArea[e.date] ??= new Map());
    areas.set(area, (areas.get(area) ?? 0) + 1);
  }
  return {
    shows: capPreviewRows(matching, tonight, options.variant),
    counts,
    areaCounts: Object.fromEntries(Object.entries(byArea).map(([night, areas]) => [night, [...areas].sort((a,b) => b[1] - a[1] || a[0].localeCompare(b[0]))])),
    areas: [...new Set(possible.map(areaOf).filter((a): a is string => !!a))].sort(),
    styles: [...new Set(possible.flatMap(stylesOf))],
  };
}
