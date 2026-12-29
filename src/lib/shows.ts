import { GENRES, labelFromName } from "@api/_lib/listingFacts";
import { isMusicVenue } from "@api/_lib/musicVenues";
import { startTimes } from "@api/_lib/nights";
import { areaName, boroughOf } from "@/lib/areas";
import type { EventWithVenue } from "@/types";
import { GENRE_LABELS } from "@/types";

// ── Times of day ─────────────────────────────────────────────────────────────

export type TimeOfDay = "afternoon" | "evening" | "late_night";

/** Evening starts at 6 PM and late night at 11 PM. Anything earlier in the day counts as afternoon. */
export const TIMES_OF_DAY: { key: TimeOfDay; label: string }[] = [
  { key: "afternoon", label: "Afternoon" },
  { key: "evening", label: "Evening" },
  { key: "late_night", label: "Late night" },
];

const hourOf = (time: string) => Number(time.slice(0, 2));

function timeOfDay(hour: number): TimeOfDay {
  if (hour < 5 || hour >= 23) return "late_night";
  return hour < 18 ? "afternoon" : "evening";
}

/** Whether any set of the show starts at that time of day. Shows with no listed time never match. */
export const isAt = (e: EventWithVenue, time: TimeOfDay) =>
  startTimes(e).some((t) => timeOfDay(hourOf(t)) === time);

export interface HourColumn {
  /** The time of day this column opens, when it is the first of it. */
  opens?: TimeOfDay;
  hour: number;
  shows: EventWithVenue[];
}

/** One night split by first start time: everything before 6 PM, each hour to 10 PM, then 11 PM on. */
export function hourColumns(shows: EventWithVenue[]): { columns: HourColumn[]; untimed: EventWithVenue[] } {
  const timed = shows.filter((e) => e.time_start);
  const inColumn = (hour: number) =>
    timed.filter((e) => {
      const h = hourOf(e.time_start!);
      const time = timeOfDay(h);
      if (time === "evening") return h === hour;
      return hour === (time === "afternoon" ? 0 : 23);
    });
  const early = inColumn(0);
  return {
    columns: [
      { opens: "afternoon", hour: early.length ? Math.min(...early.map((e) => hourOf(e.time_start!))) : 12, shows: early },
      { opens: "evening", hour: 18, shows: inColumn(18) },
      ...[19, 20, 21, 22].map((hour) => ({ hour, shows: inColumn(hour) })),
      { opens: "late_night", hour: 23, shows: inColumn(23) },
    ],
    untimed: shows.filter((e) => !e.time_start),
  };
}

// ── Kinds of music ───────────────────────────────────────────────────────────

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
  e.venues.neighborhood ? areaName(e.venues.neighborhood) : null;

/** The area shown beside a show, or its borough or city when the neighborhood isn't known. */
export function placeOf(e: EventWithVenue): string {
  return areaOf(e) ?? e.venues.address.split(",").at(-2)?.trim() ?? "New York";
}

export function matches(e: EventWithVenue, f: Filters): boolean {
  if (f.styles.length && !stylesOf(e).some((s) => f.styles.includes(s))) return false;
  // Shows with no listed price are neither free nor paid.
  if (f.prices.length && !f.prices.some((p) => (p === "free" ? e.price_type === "free" : e.price_type && e.price_type !== "free")))
    return false;
  return !f.areas.length || f.areas.includes(areaOf(e) ?? "");
}

/** How many shows each area has, most first. */
export function areaCounts(shows: EventWithVenue[]): [area: string, count: number][] {
  const counts = new Map<string, number>();
  for (const e of shows) {
    const area = areaOf(e);
    if (area) counts.set(area, (counts.get(area) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export interface VenueShows {
  venue: EventWithVenue["venues"];
  shows: EventWithVenue[];
}

/** Shows grouped by venue, busiest venue first. */
export function byVenue(shows: EventWithVenue[]): VenueShows[] {
  const groups = new Map<string, VenueShows>();
  for (const e of shows) {
    const group = groups.get(e.venue_id);
    if (group) group.shows.push(e);
    else groups.set(e.venue_id, { venue: e.venues, shows: [e] });
  }
  return [...groups.values()].sort(
    (a, b) => b.shows.length - a.shows.length || a.venue.name.localeCompare(b.venue.name),
  );
}

export function searchShows(shows: EventWithVenue[], query: string): EventWithVenue[] {
  const words = plain(query).split(" ").filter(Boolean);
  if (!words.length) return [];
  return shows.filter((e) => {
    const text = plain([e.event_name, e.artist_name, e.venues.name, areaOf(e), styleLabel(e)].join(" "));
    return words.every((w) => text.includes(w));
  });
}

/** Lowercase, without accents or curly quotes, so "barbes" finds "Barbès". */
export const plain = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[‘’]/g, "'").toLowerCase().replace(/\s+/g, " ").trim();

// ── Pages people look for ────────────────────────────────────────────────────
// Drawn by the app. The ones search engines read, such as /jazz/nyc, come from api/_lib/topics.ts.

export interface Guide {
  path: string;
  title: string;
  /** Tonight only, or the next seven nights. */
  when: "tonight" | "week";
  matches: (e: EventWithVenue) => boolean;
}

const isFreeIn = (borough: string) => (e: EventWithVenue) =>
  e.price_type === "free" && boroughOf(e.venues.neighborhood) === borough;

export const GUIDES: Guide[] = [
  {
    path: "/open-mics-and-jams/nyc",
    title: "Open mics and jams this week",
    when: "week",
    matches: (e) => stylesOf(e).includes("jam"),
  },
  {
    path: "/tonight/free-in-brooklyn",
    title: "Free live music in Brooklyn tonight",
    when: "tonight",
    matches: isFreeIn("Brooklyn"),
  },
  {
    path: "/tonight/free-in-manhattan",
    title: "Free live music in Manhattan tonight",
    when: "tonight",
    matches: isFreeIn("Manhattan"),
  },
  {
    path: "/tonight/jazz",
    title: "Jazz in New York tonight",
    when: "tonight",
    matches: (e) => stylesOf(e).includes("jazz"),
  },
  {
    path: "/tonight/djs",
    title: "DJs and dancing tonight",
    when: "tonight",
    matches: (e) => stylesOf(e).includes("dj"),
  },
];

// ── Suggestions ──────────────────────────────────────────────────────────────

/** What is remembered, on this device only, about a show someone saved or opened. */
export interface Seed {
  id: string;
  name: string;
  venueId: string;
  area: string | null;
  styles: StyleKey[];
  free: boolean;
  how: "saved" | "opened";
}

export const seedFrom = (e: EventWithVenue, how: Seed["how"]): Seed => ({
  id: e.id,
  name: e.event_name,
  venueId: e.venue_id,
  area: areaOf(e),
  styles: stylesOf(e),
  free: e.price_type === "free",
  how,
});

function likeness(e: EventWithVenue, seed: Seed): number {
  const sharesStyle = stylesOf(e).some((s) => s !== "live" && seed.styles.includes(s));
  return (
    (sharesStyle ? 2 : 0) +
    (e.venue_id === seed.venueId ? 2 : 0) +
    (areaOf(e) && areaOf(e) === seed.area ? 2 : 0) +
    (seed.free && e.price_type === "free" ? 1 : 0)
  );
}

/** For each of the latest few shows someone saved or opened, up to three coming shows like it. */
export function picksFor(seeds: Seed[], coming: EventWithVenue[], groups = 3): { seed: Seed; shows: EventWithVenue[] }[] {
  const used = new Set(seeds.map((s) => s.id));
  const usedNames = new Set(seeds.map((s) => plain(s.name)));
  const picks: { seed: Seed; shows: EventWithVenue[] }[] = [];
  for (const seed of seeds) {
    if (picks.length === groups) break;
    const shows: EventWithVenue[] = [];
    const ranked = coming
      .map((e) => ({ e, score: likeness(e, seed) }))
      .filter(({ score }) => score > 1)
      .sort((a, b) => b.score - a.score);
    for (const { e } of ranked) {
      if (shows.length === 3) break;
      const name = plain(e.event_name);
      if (used.has(e.id) || usedNames.has(name)) continue;
      used.add(e.id);
      usedNames.add(name);
      shows.push(e);
    }
    if (shows.length) picks.push({ seed, shows });
  }
  return picks;
}

/** One show a night: free ones and known music rooms first, without repeating a venue or, if it can, a style. */
export function bestOfEachNight(shows: EventWithVenue[], nights: string[]): EventWithVenue[] {
  const venues = new Set<string>();
  const recentStyles: StyleKey[] = [];
  return nights.flatMap((night) => {
    const score = (e: EventWithVenue) =>
      (e.price_type === "free" ? 2 : 0) +
      (isMusicVenue(e.venues.name) ? 2 : 0) +
      (stylesOf(e)[0] === "live" ? 0 : 1) -
      (recentStyles.includes(stylesOf(e)[0]) ? 3 : 0);
    const [best] = shows
      .filter((e) => e.date === night && !venues.has(e.venue_id) && isAt(e, "evening"))
      .sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id));
    if (!best) return [];
    venues.add(best.venue_id);
    recentStyles.push(stylesOf(best)[0]);
    if (recentStyles.length > 3) recentStyles.shift();
    return [best];
  });
}
