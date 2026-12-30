// What we know about single venues whose pages mislead the scraper. Each rule comes from comparing
// our listings with the venue's own site. Add one only when no general rule can catch the problem.

import { normalizeName } from "./scrapeRules.js";

type VenueRule = {
  /** The page shows old events, or no dates at all, so nothing on it can be trusted. */
  outdated?: true;
  /** The schedule tags every entry with a room, and only this one is open to the public. */
  publicRoom?: string;
  /** The calendar covers many places, and only shows at this one belong on the pin. */
  onlyAt?: RegExp;
  /** Read only the main page: the pages it links to are about other places. */
  onePage?: true;
  /** The page to read in place of the homepage, when that one names no shows. */
  calendar?: string;
  /** Shows the venue puts on somewhere we don't list. */
  elsewhere?: RegExp;
  /** Not a place with shows, or its site gives no days for them, so nothing is ever listed. */
  noShows?: true;
  /** Nights that the scraper puts on the wrong day. `as` gives one name to a night that two pages call differently. */
  nights?: { name: RegExp; when: string; as?: string }[];
};

const RULES: Record<string, VenueRule> = {
  // Den of Splendor: its "Superbowl watch party" on February 11 is from 2024. Checked 2026-12-26.
  "562ffa3b-ccc4-4fad-b9ca-6e907b12d6e1": { outdated: true },
  // Marian's Brooklyn: every event on its page is from 2023. Checked 2026-12-26.
  "068ab9e0-abc7-47e7-b5bc-1d71854cea79": { outdated: true },
  // Unveiled New York: its events page prints no dates, so ours were guesses. Checked 2026-12-26.
  "75af5a5d-c786-46a3-943b-7e8c22bc9473": { outdated: true },
  // Duff's: its Peter Steele tribute nights are from 2013 to 2017. Checked 2026-12-26.
  "03efeff3-e61d-4767-af4d-255b3356e5af": { outdated: true },
  // Hi-Note Radio (hnt.fm): "Radio" and "The Booth" are broadcasts. Only "The Room" has an audience.
  "a76dcff0-b6f3-4e60-a2f0-73caeb768bc4": { publicRoom: "The Room" },
  // Candlelight Concerts: about eight churches and halls. Our pin is at 157 Montague St.
  "1153c123-200f-4c50-a699-3b6d5f780a95": { onlyAt: /\bst\.? ann\b|\b157 montague\b/i, onePage: true },
  // The Sultan Room sells tickets for parties at Xanadu, a roller rink nearby.
  "3389e3d9-94a8-4d43-a487-0d3f52c83c08": { elsewhere: /\bxanadu\b/i },
  // Elsewhere also lists parties it puts on at 99 Scott, a few blocks away. Checked 2026-12-28.
  "aa376d70-3d11-4664-88c6-21b9c8217f6b": { elsewhere: /(?:\bat|@) 99 scott\b/i },
  // Both use the Bowery Presents calendar, which covers venues as far as Port Chester. Checked 2026-12-29.
  "648cd017-595d-409e-848d-d9625a9c9d68": { onlyAt: /\bmusic hall of williamsburg\b/i },
  "fc78c08d-36d5-4d13-a66a-d23961aec7d9": { onlyAt: /\bterminal 5\b/i },
  // Crown Club: a members' lounge in Barclays Center, whose site lists the whole arena. Checked 2026-12-29.
  "d73fa16f-f355-4453-a45c-04be346fe099": { onlyAt: /\bcrown club\b/i },
  // A shop that sells karaoke machines, and a bar in East Durham, two hours north of the city. Checked 2026-12-29.
  "dd0c4e2f-b104-4231-b551-1b01838e9938": { noShows: true },
  "8309bcba-f238-468f-8753-97e99837b9e6": { noShows: true },
  // A choir that sings in other halls, and a second pin for LPR. Checked 2026-12-29.
  "69e0c5ff-66f5-4dd5-b8a5-53e102fb523a": { noShows: true },
  "eae75b32-9799-463c-8336-67af2a6af2ae": { noShows: true },
  // Rewind: "Private karaoke rooms", to book. Checked 2026-12-29.
  "e66cae3b-072b-4fdb-96d6-97d688db5600": { noShows: true },
  // More karaoke by the room, with room rates or party minimums for prices and no public night:
  // Gagopa, Beats Karaoke Cafe, Muses 35, Radio Star and Whiskey Cellar. Checked 2026-12-29.
  "e6bc3494-587c-47cf-b015-7c3a559a2588": { noShows: true },
  "b6e36f88-7107-4392-b2e5-c443a9b91ad2": { noShows: true },
  "3a64dd5f-25de-474f-a512-01b2c475154e": { noShows: true },
  "89681bcd-2847-4e27-a4c9-16ba7dc3b4f0": { noShows: true },
  "3458c744-7a0b-4445-8bcb-e3b14a0400c4": { noShows: true },
  // Union Square Loft: a loft to rent for private events. Checked 2026-12-29.
  "d8267762-9f35-4c7f-bfee-e0d9a85cb7a6": { noShows: true },
  // Singing workshops at Teachers College. Checked 2026-12-29.
  "72de3682-7a4f-43f8-b46e-acc7f1b001d0": { noShows: true },
  // Le Fanfare: promises live jazz but names no days, so its opening hours became shows. Checked 2026-12-29.
  "bfcfd95a-971f-4316-a33c-db960ad14de2": { noShows: true },
  // RT60: "every Wednesday through Saturday". Checked 2026-12-29.
  "3c840538-3f6d-4474-98d3-7149061ea2cb": { nights: [{ name: /^djs?$/i, when: "Wednesdays | Thursdays | Fridays | Saturdays", as: "DJs" }] },
  // Le Roi: its homepage says "Monday KARAOKE" and "Thursday karaoke". Checked 2026-12-29.
  "6e911c19-093e-41df-8bf7-142780d4a0ce": { nights: [{ name: /\bkaraoke\b/i, when: "Mondays | Thursdays", as: "Karaoke" }] },
  // Flairmaison: its page says "Every Monday". Checked 2026-12-29.
  "75eedd5d-2136-4902-8089-d8ab341d78fe": { nights: [{ name: /\blofi jazz remix\b/i, when: "Mondays", as: "LoFi Jazz Remix Night" }] },
  // Jalopy: its homepage names no shows and links here for them. Checked 2026-12-29.
  "72e92ea4-0cd8-4f2d-974a-325ebe688d40": { calendar: "https://jalopytheatre.netlify.app/performances", onePage: true },
  // Smoke: its homepage names no shows and needs Firecrawl. Its ticket page does. Checked 2026-12-29.
  "a24ac54c-8ce7-4270-a835-2527a285ea5e": { calendar: "https://tickets.smokejazz.com/" },
  // Close Up: its own calendar page now lists nothing, and its site sends visitors here. Checked 2026-12-29.
  "f486174f-20e9-4565-ad41-9daf1cd759f8": { calendar: "https://tickets.closeupnyc.com/" },
  // Threes Brewing Gowanus: this page is the Gowanus part of a calendar shared with Greenpoint. Checked 2026-12-29.
  "c7899c28-7231-4371-b9ae-44f1661cb2b3": { onePage: true },
  // Bronx Music Hall: its homepage dates its shows, and its other pages describe series without dates. Checked 2026-12-29.
  "996b5fb1-4d96-418c-b852-f3b7613cf5d3": { onePage: true },
  // pinkFROG: its homepage doesn't name its Sunday jam, and its menu calls the page "Current Events". Checked 2026-12-29.
  "2b45c36b-6761-463f-9e09-114443f73291": { calendar: "https://pinkfrogcafe.com/?page_id=135" },
  // Idaho: its homepage says "Monday", the jam's own page says which Mondays. Checked 2026-12-26.
  "b9926b6e-e91a-42ba-b04c-82e4f7788718": { nights: [{ name: /\bold[- ]th?(?:yme|ime) jam\b/i, when: "1st & 3rd Mondays", as: "Old-Thyme Jam" }] },
  // On The 7: its page says "Live Music Wednesdays, Fridays, & Saturdays", without dates. Checked 2026-12-28.
  "5299898b-bf9f-4c76-b9f3-7ba42a92d55c": { nights: [{ name: /\blive music\b/i, when: "Wednesdays | Fridays | Saturdays", as: "Live Music" }] },
  // Desert 5 Spot: both are under "SUNDAYS" on its page, and were saved as Thursday. Checked 2026-12-27.
  "ca06d06b-c170-44c0-98ee-64325a64a48d": { nights: [{ name: /^(?:buckaroo|buck wild line dancing)$/i, when: "Sundays" }] },
};

export const isOutdated = (venueId: string): boolean => RULES[venueId]?.outdated === true;

export const readsOnePage = (venueId: string): boolean => RULES[venueId]?.onePage === true;

/** Where a scrape of this venue starts. */
export const startPage = (venueId: string, homepage: string): string => RULES[venueId]?.calendar ?? homepage;

/**
 * Shows read from a calendar shared by many venues, before the scraper checked where each one is.
 * They stay hidden until the venue is read again, because nothing saved tells which are wrong.
 */
export const isUnplaced = (venueId: string, parsedAt: string | null): boolean =>
  venueId === "648cd017-595d-409e-848d-d9625a9c9d68" && (parsedAt ?? "") < "2026-12-29T14:05";

/** Before this moment the scraper didn't know these rules, so what it saved then can be wrong. */
export const RULES_SINCE = "2026-12-30T04:30:00.000Z";

/**
 * Venues to read once more after RULES_SINCE, ahead of their turn.
 * One that needs Firecrawl is tried again in each run until today's allowance has room.
 */
export const REREAD = [
  "2b45c36b-6761-463f-9e09-114443f73291", // pinkFROG: its Sunday jam on a Tuesday, and free despite a $10 minimum
  "87828ed3-433b-4ab7-82aa-e86e5a3fc201", // Haswell Green's: a weekend food minimum as every show's price
  // Parties that end after midnight were listed on two nights:
  "536cc759-f89a-47c0-a7a0-30f23725f76e", // The Wolfhound
  // Read before a browser read waited for calendars that load late, and came up empty or failed:
  "96135f3a-273b-40ee-b489-e7533e230d69", // Eavesdrop
  "926703df-4e1b-4f96-9a42-75988aeaf057", // Baker Falls
  "648cd017-595d-409e-848d-d9625a9c9d68", // Music Hall of Williamsburg: listed shows at other venues
];

/** Whether a venue is being read again because what an earlier scrape saved for it was wrong. */
export const isReread = (v: { id: string; last_scraped_at: string | null }): boolean =>
  REREAD.includes(v.id) && v.last_scraped_at !== null && v.last_scraped_at < RULES_SINCE;

/** True when finding no shows is a normal answer for this venue, so old ones can go at once. */
export const canBeEmpty = (venueId: string): boolean => RULES[venueId]?.publicRoom !== undefined;

/** True for a place that never has shows of its own, so it isn't read and what was saved for it stays hidden. */
export const listsNoShows = (venue: { id: string; name?: string }): boolean => RULES[venue.id]?.noShows === true || isPrivateKaraoke(venue.name ?? "");

const DAY = /^(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat), [A-Z][a-z]{2} \d{1,2}, \d{4}$/;
const CLOCK = /^\d{1,2}:\d{2} [AP]M\b/;

/** Keeps the entries of a schedule tagged with one room. Each entry is a start and end time, then a name, then its tag. */
export function entriesIn(room: string, text: string): string {
  const kept: string[] = [];
  let day = "";
  let entry: string[] = [];
  for (const line of text.split("\n")) {
    const isTime = CLOCK.test(line);
    if (DAY.test(line)) {
      day = line;
      entry = [];
    } else if (isTime && entry.filter((l) => CLOCK.test(l)).length !== 1) {
      entry = [line];
    } else if (entry.length > 0) {
      entry.push(line);
      if (line === room) kept.push([day, ...entry].join("\n"));
    }
  }
  return kept.join("\n\n");
}

/** The part of a page that a show must appear in to count as one at this venue. */
export function trustedText(venueId: string, text: string): string {
  const room = RULES[venueId]?.publicRoom;
  return room ? entriesIn(room, text) : text;
}

export function scheduleOf(venueId: string, eventName: string): { when: string; as?: string } | null {
  return RULES[venueId]?.nights?.find((n) => n.name.test(eventName)) ?? null;
}

export type KnownVenue = { id: string; name: string; address: string | null };

const street = (address: string | null) => normalizeName((address ?? "").split(",")[0].replace(/\s*#.*$/, ""));

/** "Live at Smalls" and "Smalls Jazz Club" are the same place. */
const shortName = (name: string) =>
  normalizeName(name)
    .replace(/^(?:live )?at /, "")
    .replace(/ (?:jazz club|nyc)$/, "");

/** Karaoke by the room is something to book, not a night to go to. */
export const isPrivateKaraoke = (name: string): boolean => /\bktv\b|\bkaraoke box\b|\bprivate karaoke\b/i.test(name);

/**
 * Tells whether a show is at the venue whose calendar it is on. `place` is what the page says about
 * where it is. A room, such as "Zone One", is fine: a show only goes when the place is another
 * venue we know at another address, or when a rule above says so.
 */
export function placeCheck(venue: { id: string; name: string }, known: KnownVenue[]) {
  const rule = RULES[venue.id];
  const own = shortName(venue.name);
  const ownStreet = street(known.find((v) => v.id === venue.id)?.address ?? null);
  const others = new Set(
    known.filter((v) => v.id !== venue.id && street(v.address) && ownStreet && street(v.address) !== ownStreet).map((v) => shortName(v.name)),
  );
  // The same name can be on the list twice, or stand for this venue too.
  for (const v of known) if (street(v.address) === ownStreet) others.delete(shortName(v.name));

  return ({ event_name, place }: { event_name: string; place: string | null }): boolean => {
    if (rule?.noShows || isPrivateKaraoke(venue.name)) return false;
    if (rule?.onlyAt) return place !== null && rule.onlyAt.test(place);
    if (rule?.elsewhere?.test(`${event_name} | ${place ?? ""}`)) return false;
    if (!place) return true;
    const names = [place, place.split(/[,(|]/)[0]].map(shortName);
    return names.some((n) => ` ${n} `.includes(` ${own} `)) || !names.some((n) => others.has(n));
  };
}
