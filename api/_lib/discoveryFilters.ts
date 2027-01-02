// Shared discovery filters for the app and preview API. Keep matching semantics in one place.
import { GENRES, labelFromName, isActuallyFree } from "./listingFacts.js";
import { startTimes } from "./nights.js";
import { neighborhoodLabel } from "./topics.js";
import { plain } from "./venueList.js";
import type { EventWithVenue } from "../../src/types/index.js";

/** The genres the scraper can store in events.genres (api/_lib/listingFacts.ts), and their names. */
export const GENRE_LABELS: Record<string, string> = {
  jazz: "Jazz",
  blues: "Blues",
  rock: "Rock",
  metal: "Metal",
  pop: "Pop",
  electronic: "Electronic",
  hip_hop: "Hip-hop",
  rnb_soul: "R&B / soul",
  latin: "Latin",
  folk_country: "Folk / country",
  classical: "Classical",
  global: "Global",
};

export type TimeOfDay = "afternoon" | "evening" | "late_night";

/** Evening starts at 6 PM and late night at 11 PM. Anything earlier in the day counts as afternoon. */
export const TIMES_OF_DAY: { key: TimeOfDay; label: string }[] = [
  { key: "afternoon", label: "Afternoon" },
  { key: "evening", label: "Evening" },
  { key: "late_night", label: "Late night" },
];

export const hourOf = (time: string) => Number(time.slice(0, 2));

export function timeOfDay(hour: number): TimeOfDay {
  if (hour < 5 || hour >= 23) return "late_night";
  return hour < 18 ? "afternoon" : "evening";
}

/** Whether any set of the show starts at that time of day. Shows with no listed time never match. */
export const isAt = (e: EventWithVenue, time: TimeOfDay) =>
  startTimes(e).some((t) => timeOfDay(hourOf(t)) === time);

// ── Kinds of music ──

export type StyleKey = "jazz" | "indie" | "metal" | "pop" | "dj" | "jam" | "roots" | "hiphop" | "world" | "classical" | "live";

/** The styles that are genres, rather than a type of show. */
export type GenreStyleKey = Exclude<StyleKey, "jam" | "live">;

const GENRE_STYLE: Record<(typeof GENRES)[number], GenreStyleKey> = {
  jazz: "jazz",
  rock: "indie",
  metal: "metal",
  pop: "pop",
  electronic: "dj",
  blues: "roots",
  folk_country: "roots",
  hip_hop: "hiphop",
  rnb_soul: "hiphop",
  latin: "world",
  global: "world",
  classical: "classical",
};

/** The keys are in links people already have, so "indie" and "dj" keep theirs. */
export const STYLES: { key: StyleKey; label: string; /** Also offered as a one-tap filter. */ oneTap?: true }[] = [
  { key: "jazz", label: "Jazz", oneTap: true },
  { key: "indie", label: "Rock", oneTap: true },
  { key: "metal", label: "Metal", oneTap: true },
  { key: "pop", label: "Pop", oneTap: true },
  { key: "dj", label: "Electronic / dance", oneTap: true },
  { key: "jam", label: "Open mics and jams", oneTap: true },
  { key: "roots", label: "Blues, folk, country" },
  { key: "hiphop", label: "Hip-hop, soul, funk" },
  { key: "world", label: "Latin, Afro, Caribbean" },
  { key: "classical", label: "Classical" },
  { key: "live", label: "Other live music" },
];

/** The genre a show most likely is, or null when nothing shows it. */
const mainGenre = (e: EventWithVenue) => GENRES.find((g) => g === e.genres?.[0]) ?? null;

/**
 * What a show counts as: its one most likely genre, plus open mic or jam. A DJ night is for dancing,
 * so it is always "dj" too. A show nothing is known about is "live".
 */
export function stylesOf(e: EventWithVenue): StyleKey[] {
  const genre = mainGenre(e);
  const styles = new Set<StyleKey>(genre ? [GENRE_STYLE[genre]] : []);
  if (e.event_type === "open_mic" || e.event_type === "jam_session") styles.add("jam");
  if (e.event_type === "dj") styles.add("dj");
  return styles.size ? [...styles] : ["live"];
}

/** The style of the show's one most likely genre, or null when the genre isn't known. */
export function genreStyle(e: EventWithVenue): GenreStyleKey | null {
  const genre = mainGenre(e);
  return genre ? GENRE_STYLE[genre] : null;
}

/** "Metal", or null when the genre isn't known. Nothing else may stand in for a genre. */
export function genreLabel(e: EventWithVenue): string | null {
  const genre = mainGenre(e);
  return genre && GENRE_LABELS[genre];
}

const TYPE_LABELS: Record<string, string> = {
  open_mic: "Open mic",
  jam_session: "Jam session",
  dj: "DJ",
};

/** "Open mic", "DJ" or "Karaoke", or null for a show like any other. */
export function typeLabel(e: EventWithVenue): string | null {
  return labelFromName(e.event_name) ?? (e.event_type === "live_band" ? null : (TYPE_LABELS[e.event_type] ?? null));
}

/** For sentences and search: "Jam session, Jazz", or "Live music" when nothing more is known. It isn't a genre. */
export function styleLabel(e: EventWithVenue): string {
  return [typeLabel(e), genreLabel(e)].filter(Boolean).join(", ") || "Live music";
}

// ── Filters ──────────────────────────────────────────────────────────────────

export interface Filters {
  styles: StyleKey[];
  prices: ("free" | "paid")[];
  areas: string[];
}
export const NO_FILTERS: Filters = { styles: [], prices: [], areas: [] };
export const filterCount = (f: Filters) => f.styles.length + f.prices.length + f.areas.length;

/**
 * The filters in words, such as "Showing: Jazz, Free." When most styles are on, it names the ones
 * left out instead: "Hiding: DJs." Empty when nothing is filtered.
 */
export function filtersInWords({ styles, prices, areas }: Filters): string {
  const labels = (on: boolean) => STYLES.filter(({ key }) => styles.includes(key) === on).map((s) => s.label);
  const most = styles.length > STYLES.length / 2;
  const showing = [...(most ? [] : labels(true)), ...prices.map((p) => (p === "free" ? "Free" : "Paid")), ...areas];
  const hiding = most ? labels(false) : [];
  return [showing.length && `Showing: ${showing.join(", ")}.`, hiding.length && `Hiding: ${hiding.join(", ")}.`].filter(Boolean).join(" ");
}

export const areaOf = (e: EventWithVenue): string | null =>
  e.venues.neighborhood ? neighborhoodLabel(e.venues.neighborhood) : null;

/** The area shown beside a show, or its borough or city when the neighborhood isn't known. */
export function placeOf(e: EventWithVenue): string {
  return areaOf(e) ?? e.venues.address.split(",").at(-2)?.trim() ?? "New York";
}

export function matches(e: EventWithVenue, f: Filters): boolean {
  if (f.styles.length && !stylesOf(e).some((s) => f.styles.includes(s))) return false;
  // Shows with no listed price are neither free nor paid.
  if (f.prices.length && !f.prices.some((p) => (p === "free" ? isActuallyFree(e) : !isActuallyFree(e) && (e.price_type != null || e.minimum_spend_required || !!e.minimum_spend_amount))))
    return false;
  return !f.areas.length || f.areas.includes(areaOf(e) ?? "");
}

export function searchShows(shows: EventWithVenue[], query: string): EventWithVenue[] {
  const words = plain(query).split(" ").filter(Boolean);
  if (!words.length) return [];
  return shows.filter((e) => {
    const text = plain([e.event_name, e.artist_name, e.venues.name, areaOf(e), styleLabel(e)].join(" "));
    return words.every((w) => text.includes(w));
  });
}
