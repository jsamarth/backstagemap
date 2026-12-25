// The pages people search for ("open mics in Brooklyn"): which ones exist, and which shows
// belong on each. Pure code, so the site, the sitemap and the tests all agree.

import { NEIGHBORHOODS } from "./neighborhoods.js";
import { addDays, nycToday } from "./scrapeRules.js";
import type { SeoEvent, SeoVenue } from "./seo.js";

/**
 * Whether "free" in the listings can be trusted. Until the scraper only keeps it when a
 * venue's page says so, many are guesses, so no page may promise free shows.
 */
export const FREE_IS_RELIABLE = false;

/** The furthest ahead any topic page looks. */
export const MAX_TOPIC_WEEKS = 4;
/** Fewer shows or venues than this and a page isn't worth showing in search results. */
export const MIN_SHOWS = 5;
export const MIN_VENUES = 2;

const LATE_NIGHT_HOURS = 4;

/** The date "tonight" means in New York: it runs until 4 AM. */
export function tonightNyc(now: Date = new Date()): string {
  return nycToday(new Date(now.getTime() - LATE_NIGHT_HOURS * 3_600_000));
}

/** Friday to Sunday, starting today once the weekend has begun. */
export function weekend(tonight: string): { start: string; end: string } {
  const [y, m, d] = tonight.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (day === 0) return { start: tonight, end: tonight };
  return { start: day >= 5 ? tonight : addDays(tonight, 5 - day), end: addDays(tonight, 7 - day) };
}

// ── Places ───────────────────────────────────────────────────────────────────

export interface Place {
  slug: string;
  /** As in "live music in ...". */
  name: string;
  borough?: string;
  /** Neighborhood keys the page covers. None means the whole borough, or the whole city. */
  keys?: string[];
}

const inBorough = (borough: string, places: [slug: string, name: string, keys: string[]][]): Place[] =>
  places.map(([slug, name, keys]) => ({ slug, name, borough, keys }));

export const PLACES: Place[] = [
  { slug: "nyc", name: "NYC" },
  { slug: "brooklyn", name: "Brooklyn", borough: "Brooklyn" },
  { slug: "manhattan", name: "Manhattan", borough: "Manhattan" },
  { slug: "queens", name: "Queens", borough: "Queens" },
  ...inBorough("Brooklyn", [
    ["williamsburg", "Williamsburg", ["williamsburg", "east_williamsburg", "south_williamsburg"]],
    ["bushwick", "Bushwick", ["bushwick", "bushwick_(west)", "bushwick_(east)"]],
    ["bed-stuy", "Bed-Stuy", ["bed_stuy", "bedford_stuyvesant_(east)", "bedford_stuyvesant_(west)"]],
    ["greenpoint", "Greenpoint", ["greenpoint"]],
    ["fort-greene-clinton-hill", "Fort Greene and Clinton Hill", ["fort_greene", "clinton_hill"]],
    ["park-slope", "Park Slope", ["park_slope"]],
    ["gowanus-red-hook", "Gowanus, Carroll Gardens and Red Hook", ["carroll_gardens_cobble_hill_gowanus_red_hook"]],
    ["brooklyn-heights", "Brooklyn Heights", ["brooklyn_heights"]],
    ["crown-heights", "Crown Heights", ["crown_heights_(north)", "crown_heights_(south)"]],
  ]),
  ...inBorough("Manhattan", [
    ["east-village", "the East Village", ["east_village"]],
    ["west-village", "the West Village", ["west_village"]],
    ["greenwich-village", "Greenwich Village", ["greenwich_village"]],
    ["lower-east-side", "the Lower East Side", ["lower_east_side"]],
    ["chelsea", "Chelsea", ["chelsea", "chelsea_hudson_yards"]],
    ["hells-kitchen", "Hell's Kitchen", ["hells_kitchen"]],
    [
      "midtown",
      "Midtown",
      ["midtown", "midtown_times_square", "midtown_south_flatiron_union_square", "east_midtown_turtle_bay"],
    ],
    ["harlem", "Harlem", ["harlem_(north)", "harlem_(south)"]],
  ]),
  ...inBorough("Queens", [["ridgewood", "Ridgewood", ["ridgewood"]]]),
];

const NEIGHBORHOOD_INFO = new Map(
  Object.entries(NEIGHBORHOODS).flatMap(([borough, names]) =>
    Object.entries(names).map(([key, label]) => [key, { label, borough }] as const),
  ),
);

/** "greenwich_village" as "Greenwich Village". */
export function neighborhoodLabel(key: string): string {
  return (
    NEIGHBORHOOD_INFO.get(key)?.label ??
    key
      .replace(/_?\([^)]*\)/g, "")
      .split("_")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ")
  );
}

export function boroughOf(venue: Pick<SeoVenue, "neighborhood" | "address">): string | null {
  const known = venue.neighborhood ? NEIGHBORHOOD_INFO.get(venue.neighborhood) : undefined;
  if (known) return known.borough;
  return venue.address.match(/,\s*(Brooklyn|Bronx|Queens|Staten Island)\b/i)?.[1] ?? null;
}

function isIn(place: Place, venue: SeoVenue | null): boolean {
  if (place.slug === "nyc") return true;
  if (!venue) return false;
  return place.keys ? place.keys.includes(venue.neighborhood ?? "") : boroughOf(venue) === place.borough;
}

/** The page for a venue's neighborhood, if there is one. */
export function placeOf(venue: Pick<SeoVenue, "neighborhood">): Place | undefined {
  return PLACES.find((p) => p.keys?.includes(venue.neighborhood ?? ""));
}

// ── Kinds of show ────────────────────────────────────────────────────────────

export interface Kind {
  slug: string;
  /** Starts a heading: "Open mics" in "Open mics in Brooklyn". */
  heading: string;
  /** Counts shows: "3 open mics". */
  one: string;
  many: string;
  /** Says what the page leaves in or out, where that isn't obvious. */
  note?: string;
  /** Whether single neighborhoods get a page too, or only the city and its boroughs. */
  neighborhoods: boolean;
  /** How far ahead its pages look. Longer for things that happen weekly or less. */
  weeks: 2 | 4;
  matches: (e: SeoEvent) => boolean;
}

// Jazz clubs whose names don't say so.
const JAZZ_CLUBS =
  /^(arthur's tavern|bar bayeux|birdland|blue note|cafe ornithology|cellar dog|dizzy's club|mezzrow|ornithology|smalls|smoke|the django|village vanguard|zinc bar)\b/i;

export const KINDS: Kind[] = [
  {
    slug: "live-music",
    heading: "Live music",
    one: "show",
    many: "shows",
    neighborhoods: true,
    weeks: 2,
    matches: () => true,
  },
  {
    slug: "free-live-music",
    heading: "Free live music",
    one: "free show",
    many: "free shows",
    note: "Free means no cover or ticket. Some venues still ask you to buy a drink.",
    neighborhoods: true,
    weeks: 2,
    matches: (e) => e.price_type === "free",
  },
  {
    slug: "open-mics",
    heading: "Open mics",
    one: "open mic",
    many: "open mics",
    note: "Sign-up rules differ by venue, so check its page before you bring a song.",
    neighborhoods: false,
    weeks: 4,
    matches: (e) => /\bopen[\s-]?(mic|mike|stage)\b/i.test(e.event_name),
  },
  {
    slug: "jam-sessions",
    heading: "Jam sessions",
    one: "jam session",
    many: "jam sessions",
    note: "Not every jam is open to anyone who turns up, so ask the venue before you bring an instrument.",
    neighborhoods: false,
    weeks: 4,
    // The listing's type alone is often a guess.
    matches: (e) => e.event_type === "jam_session" && /\bjam\b|seisi[uú]n/i.test(e.event_name),
  },
  {
    slug: "jazz",
    heading: "Jazz",
    one: "jazz show",
    many: "jazz shows",
    note: "This page includes shows billed as jazz and shows at the city's jazz clubs.",
    neighborhoods: true,
    weeks: 2,
    matches: (e) =>
      e.event_type !== "dj" &&
      (/jazz/i.test(e.event_name) || /jazz/i.test(e.venues?.name ?? "") || JAZZ_CLUBS.test(plainQuotes(e.venues?.name))),
  },
  {
    slug: "dj-nights",
    heading: "DJ nights",
    one: "DJ night",
    many: "DJ nights",
    neighborhoods: false,
    weeks: 2,
    matches: (e) => e.event_type === "dj",
  },
];

function plainQuotes(s = ""): string {
  return s.replace(/[‘’]/g, "'");
}

// ── Topics ───────────────────────────────────────────────────────────────────

export interface Topic {
  path: string;
  kind: Kind;
  place: Place;
  when: "upcoming" | "tonight" | "weekend";
  heading: string;
}

const LIVE = KINDS[0];
const NYC = PLACES[0];

export const TOPICS: Topic[] = [
  { path: "/live-music/tonight", kind: LIVE, place: NYC, when: "tonight", heading: "Live music in NYC tonight" },
  { path: "/live-music/this-weekend", kind: LIVE, place: NYC, when: "weekend", heading: "Live music in NYC this weekend" },
  ...KINDS.filter((k) => FREE_IS_RELIABLE || k.slug !== "free-live-music").flatMap((kind) =>
    PLACES.filter((p) => kind.neighborhoods || !p.keys).map(
      (place): Topic => ({
        path: `/${kind.slug}/${place.slug}`,
        kind,
        place,
        when: "upcoming",
        heading: `${kind.heading} in ${place.name}`,
      }),
    ),
  ),
];

export function findTopic(kind: string, place: string): Topic | undefined {
  return TOPICS.find((t) => t.path === `/${kind}/${place}`);
}

/** A topic's shows, in order, from tonight on. */
export function topicEvents(topic: Topic, upcoming: SeoEvent[], tonight: string): SeoEvent[] {
  const { start, end } =
    topic.when === "tonight"
      ? { start: tonight, end: tonight }
      : topic.when === "weekend"
        ? weekend(tonight)
        : { start: tonight, end: addDays(tonight, topic.kind.weeks * 7 - 1) };
  return sortShows(
    upcoming.filter(
      (e) => e.date >= start && e.date <= end && !e.hidden_reason && isIn(topic.place, e.venues) && topic.kind.matches(e),
    ),
  );
}

/** By date, then start time, with unknown times last. */
export function sortShows(events: SeoEvent[]): SeoEvent[] {
  const key = (e: SeoEvent) => `${e.date} ${e.time_start ?? "99"} ${e.event_name}`;
  return [...events].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/** Whether a page has enough on it to be offered to search engines and linked to. */
export function worthListing(events: SeoEvent[]): boolean {
  return events.length >= MIN_SHOWS && new Set(events.map((e) => e.venues?.id)).size >= MIN_VENUES;
}

/** Every topic with enough shows right now. */
export function liveTopics(upcoming: SeoEvent[], tonight: string): { topic: Topic; count: number }[] {
  return TOPICS.map((topic) => ({ topic, events: topicEvents(topic, upcoming, tonight) }))
    .filter(({ events }) => worthListing(events))
    .map(({ topic, events }) => ({ topic, count: events.length }));
}
