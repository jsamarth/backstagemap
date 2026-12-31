import { areaOf, hourOf, isAt, stylesOf, timeOfDay, type StyleKey, type TimeOfDay } from "@api/_lib/discoveryFilters";
export { areaOf, filterCount, filtersInWords, genreLabel, genreStyle, isAt, matches, NO_FILTERS, placeOf, searchShows, STYLES, styleLabel, stylesOf, TIMES_OF_DAY, type Filters, type GenreStyleKey, type StyleKey, type TimeOfDay, typeLabel } from "@api/_lib/discoveryFilters";
import { isActuallyFree } from "@api/_lib/listingFacts";
import { hasEnded } from "@api/_lib/nights";
import { distanceMiles, type Coordinates } from "@/lib/distances";
import { isMusicVenue } from "@api/_lib/musicVenues";
import { plain } from "@api/_lib/venueList";
import { boroughOf } from "@/lib/areas";
import type { EventWithVenue } from "@/types";


// ── Times of day ─────────────────────────────────────────────────────────────

export interface HourColumn {
  /** The time of day this column opens, when it is the first of it. */
  opens?: TimeOfDay;
  hour: number;
  shows: EventWithVenue[];
}

/** One night split by first start time: everything before 6 PM, each hour to 10 PM, then 11 PM on. Hours without shows are left out. */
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
  const columns = [
    { hour: Math.min(...early.map((e) => hourOf(e.time_start!))), shows: early },
    ...[18, 19, 20, 21, 22, 23].map((hour) => ({ hour, shows: inColumn(hour) })),
  ].filter((c) => c.shows.length > 0);
  return {
    columns: columns.map((c, i) => {
      const time = timeOfDay(c.hour);
      return i > 0 && timeOfDay(columns[i - 1].hour) === time ? c : { ...c, opens: time };
    }),
    untimed: shows.filter((e) => !e.time_start),
  };
}

// ── Kinds of music ───────────────────────────────────────────────────────────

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
  isActuallyFree(e) && boroughOf(e.venues.neighborhood) === borough;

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
  location?: Coordinates;
  how: "saved" | "opened";
}

export const seedFrom = (e: EventWithVenue, how: Seed["how"]): Seed => ({
  id: e.id,
  name: e.event_name,
  venueId: e.venue_id,
  area: areaOf(e),
  styles: stylesOf(e),
  free: isActuallyFree(e),
  location: { latitude: e.venues.latitude, longitude: e.venues.longitude },
  how,
});

/** Older local seeds lack coordinates, so neighborhood matching still works. */
function likeness(e: EventWithVenue, seed: Seed): number {
  const sharesStyle = stylesOf(e).some((s) => s !== "live" && seed.styles.includes(s));
  const sameVenue = e.venue_id === seed.venueId;
  const sameArea = !!seed.area && areaOf(e) === seed.area;
  const miles = seed.location ? distanceMiles(seed.location, e.venues) : Infinity;
  const nearby = Number.isFinite(miles) && miles <= 2;
  // A matching genre across the city is not a reason to send a visitor on a long trip when
  // nothing else connects it to their saved show. Old seeds have no coordinates; keep those.
  if (!sameVenue && !sameArea && !nearby && (!sharesStyle || (Number.isFinite(miles) && miles > 5))) return 0;
  return Number(sharesStyle) * 3 + Number(sameVenue) * 5 + Number(sameArea) * 5 + Number(nearby) * 2 +
    Number(seed.free && isActuallyFree(e)) + Number(!!e.time_start && e.price_confidence === "high");
}

/** Same show on another date. The UI can label this independently of a new discovery. */
export const isAnotherDate = (e: EventWithVenue, seed: Seed) =>
  e.venue_id === seed.venueId && plain(e.event_name) === plain(seed.name) && e.id !== seed.id;

/** For each recent seed, suggest up to three genuinely related, still-actionable shows. */
export function picksFor(seeds: Seed[], coming: EventWithVenue[], groups = 3, now = new Date()): { seed: Seed; shows: EventWithVenue[] }[] {
  const used = new Set(seeds.map((s) => s.id));
  const usedShows = new Set<string>();
  const picks: { seed: Seed; shows: EventWithVenue[] }[] = [];
  for (const seed of seeds) {
    if (picks.length === groups) break;
    const shows: EventWithVenue[] = [];
    const ranked = coming
      .filter((e) => !e.hidden_reason && !hasEnded(e, now))
      .map((e) => ({ e, score: likeness(e, seed) }))
      .filter(({ score }) => score > 1)
      .sort((a, b) => b.score - a.score || a.e.date.localeCompare(b.e.date) || a.e.id.localeCompare(b.e.id));
    for (const { e } of ranked) {
      if (shows.length === 3) break;
      const name = e.venue_id + "|" + plain(e.event_name);
      if (used.has(e.id) || usedShows.has(name)) continue;
      used.add(e.id);
      usedShows.add(name);
      shows.push(e);
    }
    if (shows.length) picks.push({ seed, shows });
  }
  return picks;
}

/** Start with a few concrete options without hiding any of the full list. One per venue. */
export function featureShows(shows: EventWithVenue[], limit = 4): EventWithVenue[] {
  const quality = (e: EventWithVenue) =>
    Number(!!e.time_start) * 3 + Number(e.price_confidence === "high") * 2 +
    Number(isActuallyFree(e)) * 2 + Number(stylesOf(e)[0] !== "live") + Number(!!e.source_url);
  const seen = new Set<string>();
  const featured: EventWithVenue[] = [];
  for (const e of [...shows].sort((a, b) => quality(b) - quality(a))) {
    if (featured.length >= limit) break;
    if (!e.time_start || seen.has(e.venue_id)) continue;
    seen.add(e.venue_id);
    featured.push(e);
  }
  return featured;
}

/** One show a night: free ones and known music rooms first, without repeating a venue or, if it can, a style. */
export function bestOfEachNight(shows: EventWithVenue[], nights: string[]): EventWithVenue[] {
  const venues = new Set<string>();
  const recentStyles: StyleKey[] = [];
  return nights.flatMap((night) => {
    const score = (e: EventWithVenue) =>
      (isActuallyFree(e) ? 2 : 0) +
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
