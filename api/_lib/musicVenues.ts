// Venues known for regular live music or DJ nights. The scraper takes these before bars,
// so the places most likely to have shows are refreshed first. Venues not listed here are
// still scraped, just later. The database can't tell them apart: every venue is stored
// with venue_type "bar". Add a venue by its name as it appears in the venues table.

import { genresIn, type Genre } from "./listingFacts.js";
import { normalizeName } from "./scrapeRules.js";

const MUSIC_VENUES = [
  "Alphaville", "Arlene's Grocery", "Baby's All Right", "Bar Bayeux", "Bar Next Door at La Lanterna di Vittorio",
  "Barbès", "Beacon Theatre", "Berlin", "Birdland Jazz Club", "Blue Note", "Bossa Nova Civic Club", "Brooklyn Bowl",
  "Bronx Music Hall", "Brooklyn Mirage", "Brooklyn Music Kitchen", "Brooklyn Paramount", "Brooklyn Steel", "Brownstonejazz",
  "C'mon Everybody", "Cafe Erzulie", "Cafe Ornithology", "Cafe Wha?", "Carnegie Hall", "Casanara", "Cellar Dog",
  "Chelsea Music Hall", "Chelsea Table + Stage", "City Winery New York City", "Close Up", "Desert 5 Spot",
  "Dizzy's Club", "Downtown Music Gallery", "DROM", "Elsewhere", "Five Spot Jazz", "Friends and Lovers", "Gold Sounds Bar", "Good Room",
  "Gramercy Theatre", "Groove", "H0L0", "Hammerstein Ballroom", "House of Yes", "Irving Plaza", "Jalopy Tavern", "Jalopy Theatre", "Jazz 966",
  "Jazz Genius", "Joe's Pub", "Jupiter Disco", "Kings Theatre", "Knitting Factory", "Knockdown Center",
  "Le Poisson Rouge", "LPR", "Lucinda's", "LunÀtico", "Manado's Jazz Lounge", "Market Hotel", "Melrose Ballroom", "Mezzrow",
  "Mood Ring", "Murmrr", "Music Hall of Williamsburg", "National Sawdust", "Night Club 101", "Nowadays", "Nublu",
  "Nublu Classic", "OneTwoOne Cafe", "Ornithology Jazz Club", "Otto's Shrunken Head", "Paddy Reilly's Music Bar", "Paragon", "Parkside Lounge",
  "Pete's Candy Store", "Pianos", "Public Records", "Purgatory", "Racket NYC", "Radegast Hall & Biergarten", "Radio City Music Hall",
  "Roulette", "Saint Vitus Bar", "SEEDS::Brooklyn", "ShapeShifter Lab", "Shrine", "Silo", "Sistas' Place", "Skinny Dennis", "Smalls Jazz Club",
  "Smoke Jazz & Supper Club", "Sony Hall", "Sounds of Brazil", "Terminal 5", "Terra Blues", "The Bell House",
  "The Bitter End", "The Bowery Ballroom", "The Broadway", "The Brooklyn Monarch", "The Bush", "The Cobra Club",
  "The Cutting Room", "The Django", "The Flatiron Room Murray Hill", "The Flatiron Room NoMad", "The Greene Space",
  "The Gutter", "The Iridium", "The Jazz Club at Aman New York", "The Jazz Gallery", "The Lot Radio",
  "The Mercury Lounge", "The Pocket Jazz Club", "The Red Lion NYC", "The Rep Music Cafe",
  "The Rooftop at Pier 17", "The Shed", "The Stone", "The Studio at Webster Hall", "The Sultan Room",
  "The Town Hall", "Hart Bar", "Sunny's Bar", "Tomi Jazz", "Trans-Pecos", "Troost", "TV Eye", "Union Pool", "Village Vanguard",
  "Warsaw Concerts", "Webster Hall", "Williamsburg Music Center", "Winnie's Jazz Club", "Zinc Bar",
];

const NAMES = new Set(MUSIC_VENUES.map(normalizeName));

export function isMusicVenue(name: string): boolean {
  return NAMES.has(normalizeName(name));
}

type Prioritized = { name: string; extracted_at: string | null; last_scraped_at: string | null; scrape_status?: string };

/**
 * Orders venues that are due: known music venues first, then venues whose last scrape found shows,
 * so that a night's listings don't go stale behind bars that never have any, and new venues, which
 * are only added when their site lists music. Then venues a past
 * scrape could read, then the rest. Within each group the longest-waiting venue goes first.
 */
export function prioritizeVenues<T extends Prioritized>(venues: T[]): T[] {
  const rank = (v: T) => (isMusicVenue(v.name) ? 0 : v.scrape_status === "extracted" || v.last_scraped_at === null ? 1 : v.extracted_at ? 2 : 3);
  const last = (v: T) => (v.last_scraped_at ? Date.parse(v.last_scraped_at) : 0);
  return [...venues].sort((a, b) => rank(a) - rank(b) || last(a) - last(b));
}

/** Staten Island, Queens, the Bronx and Greenpoint, where we list the least, by postal code. */
export const isQuietArea = (address: string | null): boolean => /\b(?:10[34]\d\d|11[0134]\d\d|116\d\d|11222)\b(?!.*\d)/.test(address ?? "");

// Rooms that only book one kind of music, for listings that name no genre themselves.
const VENUE_GENRES: [string, Genre][] = [
  ["Arthur's Tavern", "jazz"], ["Birdland Jazz Club", "jazz"], ["Brownstonejazz", "jazz"], ["Cellar Dog", "jazz"],
  ["Dizzy's Club", "jazz"], ["Mezzrow", "jazz"], ["Terra Blues", "blues"], ["The Django", "jazz"],
  ["Village Vanguard", "jazz"],
];
const BY_VENUE = new Map(VENUE_GENRES.map(([name, genre]) => [normalizeName(name), genre]));

/** For a listing that names no genre: what is known about who plays, then what the venue always books. */
export function fallbackGenres(venueName: string, performers: string[] = []): Genre[] {
  const fromPerformers = genresIn(...performers);
  if (fromPerformers.length > 0) return fromPerformers;
  const known = BY_VENUE.get(normalizeName(venueName));
  return known ? [known] : genresIn(venueName);
}
