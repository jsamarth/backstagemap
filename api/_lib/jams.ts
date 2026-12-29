// Jams that repeat and that the scraper can't read well: most are at places whose sites it doesn't
// read, or that only say "every Tuesday". Each was checked by hand on the venue's or the host's own
// page. The scraper run saves their next dates (see saveJams).
//
// When a venue's calendar lists the same jam, that listing wins and ours steps aside. To keep a jam on
// the site, look at its page again and update `checked`: after CHECK_AGAIN_DAYS it stops being listed.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Genre } from "./listingFacts.js";
import { ALL_ITS_OWN } from "./recurring.js";
import { MAX_DAYS_AHEAD, addDays } from "./scrapeRules.js";
import { VENUE_LOCATIONS } from "./venueLocations.js";

export const CHECK_AGAIN_DAYS = 90;
/** How far ahead repeating jams are listed. */
export const DAYS_AHEAD = 42;

/** Places we list only for their jams. Without a website address the scraper leaves them alone. */
export const JAM_VENUES: { id: string; name: string; venue_type: "bar" | "cafe" | "performance_venue" }[] = [
  { id: "9e37e0f7-f9f0-546f-9813-fc5d7fc974f5", name: "Funkadelic Studios", venue_type: "performance_venue" },
  { id: "71c2779c-43c2-5b3c-afe6-cdc8bedaa68a", name: "Kismat Indian Restaurant", venue_type: "bar" },
  { id: "7008211e-192c-584f-b277-a3df3300c25c", name: "Le Chéile", venue_type: "bar" },
  { id: "5a625ddf-2cc4-5947-8cd9-e7f77463f9ef", name: "Flushing Town Hall", venue_type: "performance_venue" },
  { id: "74461f8c-edbd-53c0-b35b-14e9559ed68d", name: "Kato Sake Works", venue_type: "bar" },
  { id: "7e720612-0975-5447-a04d-0b8fc414c17b", name: "Terraza 7", venue_type: "bar" },
  { id: "606f5318-200c-51c9-8b3f-04290cf82551", name: "An Beal Bocht Cafe", venue_type: "bar" },
  { id: "c9c542a1-822b-5df2-8d4e-60cdd5ec4185", name: "The Landmark Tavern", venue_type: "bar" },
  { id: "60f09bb7-ef66-55d2-9692-39fdad4f2f85", name: "Freddy's Bar", venue_type: "bar" },
  { id: "04b56b2c-1b9f-5660-b91f-c361da2e1eaf", name: "The Old Stone House", venue_type: "performance_venue" },
  { id: "d5d8315f-4000-5ced-87d4-8515b9d9fd40", name: "Gowanus Dredgers Boathouse", venue_type: "performance_venue" },
  { id: "0fd92e18-9c1a-577d-9410-d53c0c64500f", name: "Irish Arts Center", venue_type: "performance_venue" },
  { id: "8ce3441a-cff6-5d88-bbf5-221faa30ae25", name: "Silvana", venue_type: "bar" },
];

const SUN = 0, MON = 1, TUE = 2, WED = 3, THU = 4, FRI = 5, SAT = 6;

export type Jam = {
  venueId: string;
  /** Must differ from the name the venue's own calendar uses, so that we can tell the two apart. */
  name: string;
  /** Weekdays, every week or only in these weeks of the month: `weeks: [1, 3]` is "1st and 3rd". */
  on?: { days: number[]; weeks?: number[] };
  /** Exact dates, for jams whose page lists them. */
  dates?: string[];
  /** Last date of the season. */
  until?: string;
  /** Null when the page gives two different times. */
  start: string | null;
  end: string | null;
  /** "free", or dollars. Left out when the page doesn't say. A suggested donation is free. */
  price?: "free" | number;
  genres: Genre[];
  /** The page that says so. */
  source: string;
  checked: string;
};

const CHECKED = "2026-12-26";

export const JAMS: Jam[] = [
  // Funkadelic Studios
  {
    venueId: "9e37e0f7-f9f0-546f-9813-fc5d7fc974f5",
    name: "Funkadelic Open Jam",
    on: { days: [SAT] },
    start: "18:00",
    end: "22:00",
    price: 20,
    genres: ["rock", "rnb_soul"],
    source: "https://www.funkadelicstudios.com/open-jam",
    checked: CHECKED,
  },
  // Smalls
  {
    venueId: "af2bd54c-7e74-4c19-b07e-cc0db4213d0e",
    name: "Afternoon Jam Session",
    on: { days: [SAT, SUN] },
    start: "14:00",
    end: "17:15",
    price: "free",
    genres: ["jazz"],
    source: "https://www.smallslive.com/events/35003-smalls-afternoon-jam-session-hosted-by-marc-devine/",
    checked: CHECKED,
  },
  {
    venueId: "af2bd54c-7e74-4c19-b07e-cc0db4213d0e",
    name: "Late Night Jam Session",
    on: { days: [SUN, MON, TUE, WED, THU] },
    start: "23:55",
    end: "04:00",
    genres: ["jazz"],
    source: "https://www.smallslive.com/events/34526-jam-session-hosted-by-adam-ray/",
    checked: CHECKED,
  },
  // Jazzcultural
  {
    venueId: "d133707e-8106-44cc-a15a-6033a0d05ce8",
    name: "Afternoon Jam in the Cafe",
    on: { days: [THU, FRI, SAT] },
    start: "14:00",
    end: "18:00",
    genres: ["jazz"],
    source: "https://www.smallslive.com/events/34804-jam-in-the-cafe-with-sam-lerner/",
    checked: CHECKED,
  },
  {
    venueId: "d133707e-8106-44cc-a15a-6033a0d05ce8",
    name: "Late Jam in the Cafe",
    on: { days: [SUN, MON, TUE, WED] },
    start: "22:15",
    end: "00:00",
    genres: ["jazz"],
    source: "https://www.smallslive.com/events/34825-jam-in-the-cafe-with-yago-vazquez/",
    checked: CHECKED,
  },
  // Bar Bayeux
  {
    venueId: "72c6dfa6-375d-471b-aeab-5369fcb9a74c",
    name: "Tuesday Jazz Jam",
    on: { days: [TUE] },
    start: "20:00",
    end: "23:00",
    price: "free",
    genres: ["jazz"],
    source: "https://www.barbayeux.com/jazz",
    checked: CHECKED,
  },
  // 11th St. Bar
  {
    venueId: "a45405c9-6bc6-4b20-a79a-1614a42fcffc",
    name: "Traditional Irish Seisiún",
    on: { days: [SUN] },
    start: "21:00",
    end: null,
    price: "free",
    genres: ["folk_country"],
    source: "https://11thstbar.com/new-york-east-village-11th-st-bar-music",
    checked: CHECKED,
  },
  // Kismat Indian Restaurant
  {
    venueId: "71c2779c-43c2-5b3c-afe6-cdc8bedaa68a",
    name: "Jazz WaHi Weekly Jam",
    on: { days: [TUE] },
    start: "19:30",
    end: "22:00",
    price: "free",
    genres: ["jazz"],
    source: "https://www.jazzwahi.org/events",
    checked: CHECKED,
  },
  // Le Chéile
  {
    venueId: "7008211e-192c-584f-b277-a3df3300c25c",
    name: "Jazz WaHi Vocal Series and Jam",
    on: { days: [MON], weeks: [1] },
    start: "19:30",
    end: "22:00",
    price: "free",
    genres: ["jazz"],
    source: "https://www.jazzwahi.org/events",
    checked: CHECKED,
  },
  {
    venueId: "7008211e-192c-584f-b277-a3df3300c25c",
    name: "Bluegrass Fast Jam",
    dates: ["2027-01-12"],
    start: "18:30",
    end: null,
    genres: ["folk_country"],
    source: "https://www.meetup.com/bluegrassjams/",
    checked: CHECKED,
  },
  // An Beal Bocht Cafe
  {
    venueId: "606f5318-200c-51c9-8b3f-04290cf82551",
    name: "Traditional Irish Seisiún",
    on: { days: [SUN] },
    start: "15:30",
    end: "18:30",
    genres: ["folk_country"],
    source: "https://www.anbealbochtcafe.com/events-programs",
    checked: CHECKED,
  },
  {
    venueId: "606f5318-200c-51c9-8b3f-04290cf82551",
    name: "Bluegrass Jam",
    dates: ["2027-01-09"],
    start: "11:00",
    end: null,
    genres: ["folk_country"],
    source: "https://www.meetup.com/bluegrassjams/",
    checked: CHECKED,
  },
  // Flushing Town Hall
  {
    venueId: "5a625ddf-2cc4-5947-8cd9-e7f77463f9ef",
    name: "Monthly Jazz Jam",
    dates: ["2027-01-13", "2027-02-10", "2027-03-10"],
    start: "19:00",
    end: null,
    price: 15,
    genres: ["jazz"],
    source: "https://www.flushingtownhall.org/monthly-jazz-jams",
    checked: CHECKED,
  },
  // Moondog HiFi
  {
    venueId: "fe0c5dbf-4d07-4f95-ada7-9d3477de7252",
    name: "Wednesday Jazz Jam",
    on: { days: [WED] },
    start: "21:00",
    end: "00:00",
    price: 10,
    genres: ["jazz"],
    source: "https://shotgun.live/en/events/wednesday-j-am-zz-idan-morin-trio-7",
    checked: CHECKED,
  },
  // Dizzy's Club
  {
    venueId: "df5da27b-5831-42e5-8275-2a98ef89f5ad",
    name: "Friday Late Night Jam",
    on: { days: [FRI] },
    start: "22:45",
    end: null,
    genres: ["jazz"],
    source: "https://jazz.org/late-night-sessions-at-dizzys-club",
    checked: CHECKED,
  },
  // Zinc Bar
  {
    venueId: "78eb00a0-ef2b-4317-8d99-e210a5b88cb1",
    name: "Vandojam Jazz Jam",
    dates: ["2027-01-04"],
    start: "20:30",
    end: null,
    price: "free",
    genres: ["jazz"],
    source: "https://zincbar.com/event/caroline-davis-2/",
    checked: CHECKED,
  },
  // Terraza 7
  {
    venueId: "7e720612-0975-5447-a04d-0b8fc414c17b",
    name: "Latin Jazz Jam with John Benitez",
    dates: ["2027-01-03"],
    start: "21:00",
    end: "22:00",
    price: 15,
    genres: ["jazz", "latin"],
    source: "https://terraza7.com/detalles-y-registro/john-benitez-latin-jazz-jam-session",
    checked: CHECKED,
  },
  // Kato Sake Works
  {
    venueId: "74461f8c-edbd-53c0-b35b-14e9559ed68d",
    name: "Ba'sik Jam",
    dates: ["2026-12-27"],
    start: "19:00",
    end: "22:00",
    price: "free",
    genres: ["jazz"],
    source: "https://www.katosakeworks.com/events/basik-jam-dec-8grte-cz99z-zwrzx",
    checked: CHECKED,
  },
  // The Landmark Tavern
  {
    venueId: "c9c542a1-822b-5df2-8d4e-60cdd5ec4185",
    name: "Traditional Irish Seisiún",
    on: { days: [MON] },
    start: "20:00",
    end: "23:00",
    genres: ["folk_country"],
    source: "https://blarneystar.com/landmark.html",
    checked: CHECKED,
  },
  // Freddy's Bar
  {
    venueId: "60f09bb7-ef66-55d2-9692-39fdad4f2f85",
    name: "Irish Traditional Music Jam",
    dates: ["2026-12-27", "2027-01-24"],
    start: "14:00",
    end: null,
    price: "free",
    genres: ["folk_country"],
    source: "https://www.meetup.com/brooklyn-traditional-slow-jam/",
    checked: CHECKED,
  },
  {
    venueId: "60f09bb7-ef66-55d2-9692-39fdad4f2f85",
    name: "Traditional Irish Seisiún",
    dates: ["2027-02-28", "2027-03-28"],
    start: "15:00",
    end: "18:00",
    genres: ["folk_country"],
    source: "https://www.freddysbar.com/events",
    checked: CHECKED,
  },
  // The Old Stone House
  {
    venueId: "04b56b2c-1b9f-5660-b91f-c361da2e1eaf",
    name: "Irish Slow Jam",
    on: { days: [WED], weeks: [1] },
    start: "18:30",
    end: null,
    price: "free",
    genres: ["folk_country"],
    source: "https://www.meetup.com/brooklyn-traditional-slow-jam/",
    checked: CHECKED,
  },
  // Gowanus Dredgers Boathouse
  {
    venueId: "d5d8315f-4000-5ced-87d4-8515b9d9fd40",
    name: "Boathouse Bluegrass Jam",
    on: { days: [WED], weeks: [1, 3] },
    until: "2027-03-31",
    start: "18:00",
    end: "20:30",
    genres: ["folk_country"],
    source: "https://gowanusdredgers.org/jam/",
    checked: CHECKED,
  },
  // Irish Arts Center
  {
    venueId: "0fd92e18-9c1a-577d-9410-d53c0c64500f",
    name: "Traditional Irish Seisiún",
    dates: ["2027-02-05", "2027-05-14"],
    start: "18:00",
    end: "23:00",
    price: "free",
    genres: ["folk_country"],
    source: "https://irishartscenter.org/event/traditional-irish-sessions-fall-2026-spring-2027",
    checked: CHECKED,
  },
  // Silvana
  {
    venueId: "8ce3441a-cff6-5d88-bbf5-221faa30ae25",
    name: "Jazz Sentries Open Jam",
    dates: ["2027-03-10"],
    start: "19:00",
    end: "22:00",
    genres: ["jazz"],
    source: "https://www.silvana-nyc.com/",
    checked: CHECKED,
  },
  // The Bitter End
  {
    venueId: "680d4f06-1012-486a-a7d2-f22b7a86df40",
    name: "Richie Cannata Monday Jam",
    on: { days: [MON] },
    start: "22:00",
    end: null,
    genres: ["rock"],
    source: "http://www.bitterend.com/",
    checked: CHECKED,
  },
  // Sugar Mouse
  {
    venueId: "0af8c535-756f-404e-a058-f713b3b1292e",
    name: "Jorei Tuesday Jazz Jam",
    on: { days: [TUE] },
    start: null,
    end: null,
    price: "free",
    genres: ["jazz"],
    source: "https://www.eventbrite.com/e/free-live-jazz-jam-every-tuesday-night-jorei-jazz-2-series-tickets-967480729907",
    checked: CHECKED,
  },
];

/** Nights when a weekly jam often doesn't happen. Only an exact date lists a jam on them. */
function isHoliday(date: string): boolean {
  const day = date.slice(5);
  const thanksgiving = day >= "11-22" && day <= "11-28" && weekday(date) === THU;
  return thanksgiving || ["12-24", "12-25", "12-31", "01-01"].includes(day);
}

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** The dates to list a jam on, from today. */
export function jamDates(jam: Jam, today: string): string[] {
  if (today > addDays(jam.checked, CHECK_AGAIN_DAYS)) return [];
  const exact = (jam.dates ?? []).filter((d) => d >= today && d <= addDays(today, MAX_DAYS_AHEAD));
  const { on, until } = jam;
  if (!on) return exact;
  const repeating = Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(today, i)).filter(
    (d) =>
      on.days.includes(weekday(d)) &&
      (!on.weeks || on.weeks.includes(Math.ceil(Number(d.slice(8)) / 7))) &&
      (!until || d <= until) &&
      !isHoliday(d),
  );
  return [...new Set([...exact, ...repeating])].sort();
}

/** Names of our jams at a venue, which the scraper must not remove when its calendar leaves them out. */
export const jamNames = (venueId: string): string[] => JAMS.filter((j) => j.venueId === venueId).map((j) => j.name);

type SavedShow = {
  id: string;
  venue_id: string;
  event_name: string;
  date: string;
  time_start: string | null;
  time_end: string | null;
  price_type: string | null;
  price_amount: number | null;
  source_url: string | null;
  event_type: string;
  parsed_at: string | null;
};

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Whether the venue's own calendar already has this jam that night. */
function isListed(jam: Jam, date: string, shows: SavedShow[]): boolean {
  const ours = jamNames(jam.venueId);
  return shows.some(
    (s) =>
      s.venue_id === jam.venueId &&
      s.date === date &&
      !ours.includes(s.event_name) &&
      (s.event_type === "jam_session" || /\bjam\b|\bseisi[uú]n\b/i.test(s.event_name)) &&
      (!s.time_start || !jam.start || Math.abs(minutes(s.time_start) - minutes(jam.start)) <= 120),
  );
}

const toRow = (jam: Jam, date: string) => ({
  venue_id: jam.venueId,
  event_name: jam.name,
  date,
  time_start: jam.start,
  time_end: jam.end,
  price_type: jam.price === undefined ? null : jam.price === "free" ? "free" : "cover",
  price_amount: typeof jam.price === "number" ? jam.price : null,
  price_confidence: jam.price === undefined ? null : "high",
  genres: jam.genres,
  event_type: "jam_session",
  recurring: jam.on !== undefined,
  source_url: jam.source,
});
type Row = ReturnType<typeof toRow>;

const isSame = (row: Row, s: SavedShow) =>
  (s.time_start?.slice(0, 5) ?? null) === row.time_start &&
  (s.time_end?.slice(0, 5) ?? null) === row.time_end &&
  s.price_type === row.price_type &&
  s.price_amount === row.price_amount &&
  s.source_url === row.source_url;

/**
 * What to change so that the saved shows match the list. A row that is right is only saved again
 * once a day, to keep it from looking stale without writing every row on every run.
 */
export function planJams(shows: SavedShow[], now: Date, today: string) {
  const dayAgo = now.getTime() - 86_400_000;
  const save: Row[] = [];
  const wanted = new Set<string>();
  const key = (venueId: string, name: string, date: string) => `${venueId}|${name}|${date}`;
  const saved = new Map(shows.map((s) => [key(s.venue_id, s.event_name, s.date), s]));
  for (const jam of JAMS) {
    for (const date of jamDates(jam, today)) {
      if (isListed(jam, date, shows)) continue;
      const id = key(jam.venueId, jam.name, date);
      wanted.add(id);
      const row = toRow(jam, date);
      const old = saved.get(id);
      if (!old || !isSame(row, old) || !old.parsed_at || Date.parse(old.parsed_at) < dayAgo) save.push(row);
    }
  }
  const remove = shows
    .filter((s) => jamNames(s.venue_id).includes(s.event_name) && !wanted.has(key(s.venue_id, s.event_name, s.date)))
    .map((s) => s.id);
  return { save, remove };
}

/** Adds the venues above that the database doesn't have yet, then brings their jams up to date. */
export async function saveJams(supabase: SupabaseClient, now: Date, today: string) {
  const places = new Map(VENUE_LOCATIONS.map((v) => [v.id, v]));
  const venues = JAM_VENUES.map(({ id, name, venue_type }) => {
    const { address, latitude, longitude, neighborhood } = places.get(id)!;
    return { id, name, venue_type, address, latitude, longitude, neighborhood };
  });
  const added = await supabase.from("venues").upsert(venues, { onConflict: "id", ignoreDuplicates: true });
  if (added.error) throw new Error(`Jam venues failed: ${added.error.message}`);

  // Only venues still in the database: a removed one must not come back or stop the rest.
  const ids = [...new Set(JAMS.map((j) => j.venueId))];
  const present = await supabase.from("venues").select("id").in("id", ids);
  if (present.error) throw new Error(`Jam venues failed: ${present.error.message}`);
  const known = new Set((present.data ?? []).map((v) => v.id as string));

  const shows: SavedShow[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("show_details")
      .select("id, venue_id, event_name, date, time_start, time_end, price_type, price_amount, source_url, event_type, parsed_at")
      .in("venue_id", ids)
      .gte("date", today)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Jam lookup failed: ${error.message}`);
    shows.push(...((data ?? []) as SavedShow[]));
    if ((data ?? []).length < PAGE) break;
  }

  const plan = planJams(shows, now, today);
  const rows = plan.save.filter((r) => known.has(r.venue_id)).map((r) => ({ ...r, ...ALL_ITS_OWN, parsed_at: now.toISOString() }));
  if (rows.length > 0) {
    const { error } = await supabase.from("events").upsert(rows, { onConflict: "venue_id,date,event_name" });
    if (error) throw new Error(`Jam save failed: ${error.message}`);
  }
  if (plan.remove.length > 0) {
    const { error } = await supabase.from("events").delete().in("id", plan.remove);
    if (error) throw new Error(`Jam cleanup failed: ${error.message}`);
  }
  return { saved: rows.length, removed: plan.remove.length };
}
