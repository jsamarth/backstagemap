// Made-up venues and shows for preview sites, so a design can be tried without the live database.
// Nothing here ships to the real site: main.tsx only loads it when VITE_SAMPLE_DATA is set.

import { isListed } from "@api/_lib/listingFacts";
import { NEIGHBORHOODS } from "@api/_lib/neighborhoods";
import shapes from "@/data/areas.json";
import { addDaysISO, nycTonight } from "@/lib/dates";
import { boundsOf, type AreaShapes } from "@/lib/mapStyle";
import type { EventWithVenue, Venue } from "@/types";

type Point = [lng: number, lat: number];
type Kind = { type: EventWithVenue["event_type"]; genres: string[]; names: string[] };

/** How many venues each neighborhood gets, by its stored key. */
const VENUES_IN: Record<string, number> = {
  williamsburg: 11, east_williamsburg: 7, "bushwick_(west)": 9, greenpoint: 4, "bedford_stuyvesant_(east)": 4,
  "bedford_stuyvesant_(west)": 3, "crown_heights_(north)": 3, fort_greene: 2, clinton_hill: 2, park_slope: 4,
  carroll_gardens_cobble_hill_gowanus_red_hook: 5, east_village: 11, lower_east_side: 7, west_village: 9,
  greenwich_village: 6, chelsea_hudson_yards: 5, hells_kitchen: 5, midtown_times_square: 3, gramercy: 2,
  soho_little_italy_hudson_square: 3, tribeca_civic_center: 2, "harlem_(north)": 4, "harlem_(south)": 2,
  upper_west_side_lincoln_square: 2, ridgewood: 4, "astoria_(central)": 3, long_island_city_hunters_point: 2,
};

const FIRST = ["Amber", "Basement", "Copper", "Double", "Ember", "Folding", "Glass", "Hidden", "Ivory", "Juniper", "Kestrel", "Lantern", "Marble", "Northside", "Orchid", "Paper", "Quarter", "Rosewood", "Sable", "Tin", "Upstairs", "Velvet", "Willow", "Yonder"];
const SECOND = ["Room", "Tavern", "Cellar", "Social Club", "Hall", "Parlor", "Lounge", "Bar", "Loft", "Note", "Annex", "Back Room"];

const KINDS: Kind[] = [
  { type: "live_band", genres: ["jazz"], names: ["The Tuesday Quartet", "Lena Marlow Trio", "Blue Stoop Big Band", "Late Set with Omar Finch", "Nine Fingers Organ Trio"] },
  { type: "live_band", genres: ["blues"], names: ["Rusty Hinge Blues Band", "Mabel Crane & the Low Notes", "Slow Train Sunday"] },
  { type: "live_band", genres: ["folk_country"], names: ["Prairie Phone Booth", "Songwriters in the Round", "The Gravel Sisters"] },
  { type: "live_band", genres: ["latin"], names: ["Conjunto Medianoche", "Salsa con Luna", "Cumbia del Puente"] },
  { type: "live_band", genres: ["rock"], names: ["Paper Lanterns", "Night Bus Home", "The Spare Keys", "Static Garden", "Weekend Weather"] },
  { type: "live_band", genres: ["metal"], names: ["Iron Larder", "Grave Tenants", "Doom at the Laundromat"] },
  { type: "live_band", genres: ["pop"], names: ["Mina Vale", "Glitter Tax", "Sunday Crush"] },
  { type: "live_band", genres: ["rnb_soul"], names: ["Velvet Hours", "Soul Kitchen Revue"] },
  { type: "live_band", genres: ["classical"], names: ["Candlelit String Quartet"] },
  { type: "dj", genres: ["electronic"], names: ["DJ Marigold", "House Rules with Kito", "Deep End: All Night Long", "Warehouse Hours"] },
  { type: "open_mic", genres: [], names: ["Monday Night Open Mic", "Open Mic with Sam & Friends", "Open Mic: Three Songs Each"] },
  { type: "jam_session", genres: ["jazz"], names: ["Jazz Jam Session", "After Hours Jam"] },
  { type: "live_band", genres: [], names: ["The Borrowed Coats", "Hollow Avenue", "Tall Stories"] },
];
const STARTS = ["14:00", "16:00", "17:30", "18:00", "18:30", "19:00", "19:00", "19:30", "20:00", "20:00", "20:30", "21:00", "21:00", "21:30", "22:00", "22:30", "23:00", "23:30"];
const NIGHTS = 28;

/** The same numbers on every visit, so a link to a made-up show keeps working. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isInside([x, y]: Point, rings: Point[][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

const id = (kind: number, n: number) => `00000000-0000-4000-8${kind}00-${String(n).padStart(12, "0")}`;

export function makeSample(tonight = nycTonight()): { venues: Venue[]; shows: EventWithVenue[] } {
  const random = seeded(7);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const areas = shapes as unknown as AreaShapes;
  const names = new Map(Object.values(NEIGHBORHOODS).flatMap((group) => Object.entries(group)));
  const venues: Venue[] = [];

  for (const [key, count] of Object.entries(VENUES_IN)) {
    const area = names.get(key)!;
    const shape = areas.features.find((f) => f.properties.name === area)!;
    const [west, south, east, north] = boundsOf(areas, [area])!;
    const rings = (shape.geometry.type === "Polygon" ? shape.geometry.coordinates : shape.geometry.coordinates.flat()) as Point[][];
    for (let i = 0; i < count; ) {
      const spot: Point = [west + random() * (east - west), south + random() * (north - south)];
      if (!isInside(spot, rings)) continue;
      i++;
      const n = venues.length;
      venues.push({
        id: id(1, n),
        name: `${FIRST[n % FIRST.length]} ${SECOND[(n * 5 + Math.floor(n / FIRST.length)) % SECOND.length]}`,
        address: `${10 + Math.floor(random() * 480)} Sample St, New York, NY`,
        neighborhood: key,
        longitude: spot[0],
        latitude: spot[1],
        website_url: "https://example.com",
      });
    }
  }

  const shows: EventWithVenue[] = [];
  // Counted from a fixed day, so each date keeps its shows as the days pass.
  const day = Math.round(Date.parse(tonight) / 86_400_000);
  for (let night = 0; night < NIGHTS; night++) {
    const onNight = seeded(day + night);
    const pickTonight = <T,>(list: T[]) => list[Math.floor(onNight() * list.length)];
    venues.forEach((venue, v) => {
      const count = onNight() < 0.5 ? 0 : onNight() < 0.8 ? 1 : 2;
      for (let i = 0; i < count; i++) {
        const kind = pickTonight(KINDS);
        const price = onNight();
        shows.push({
          id: id(2, (day + night) * 1000 + v * 4 + i),
          venue_id: venue.id,
          recurring_id: null,
          event_name: pickTonight(kind.names),
          artist_name: null,
          date: addDaysISO(tonight, night),
          time_start: onNight() < 0.04 ? null : `${pickTonight(STARTS)}:00`,
          time_end: null,
          later_times: null,
          price_type: price < 0.35 ? "free" : price < 0.55 ? "cover" : price < 0.9 ? "ticketed" : null,
          price_amount: price >= 0.35 && price < 0.85 ? 10 + 5 * Math.floor(onNight() * 6) : null,
          price_confidence: price < 0.25 || (price >= 0.35 && price < 0.65) ? "high" : price < 0.8 ? "medium" : null,
          genres: kind.genres,
          event_type: kind.type,
          source_url: "https://example.com",
          hidden_reason: null,
          venues: venue,
        });
      }
      // Every sixth venue has a night that repeats every week.
      if (v % 6 === 0 && (day + night) % 7 === (v / 6) % 7) {
        shows.push({
          id: id(2, (day + night) * 1000 + v * 4 + 3),
          venue_id: venue.id,
          recurring_id: id(3, v),
          event_name: v % 12 ? "Weekly Jazz Jam" : "House Band Residency",
          artist_name: null,
          date: addDaysISO(tonight, night),
          time_start: "20:00:00",
          time_end: null,
          later_times: null,
          price_type: "free",
          price_amount: null,
          price_confidence: "high",
          genres: ["jazz"],
          event_type: v % 12 ? "jam_session" : "live_band",
          source_url: "https://example.com",
          hidden_reason: null,
          venues: venue,
        });
      }
    });
    // Show required minimums explicitly in the demo, independent of the night's random mix.
    // Reserved slot +2 keeps stable IDs and cannot collide with the normal +0/+1 or recurring +3.
    [20, null, 15].forEach((minimum, v) => {
      const venue = venues[v];
      shows.push({
        id: id(2, (day + night) * 1000 + v * 4 + 2),
        venue_id: venue.id,
        recurring_id: null,
        event_name: ["Late Jazz Trio", "Open Stage Jam", "After Dark Blues"][v],
        artist_name: null,
        date: addDaysISO(tonight, night),
        time_start: ["21:00:00", "20:00:00", "22:00:00"][v],
        time_end: null,
        later_times: null,
        price_type: "free",
        price_amount: null,
        minimum_spend_required: true,
        minimum_spend_amount: minimum,
        price_confidence: "high",
        genres: [v === 2 ? "blues" : "jazz"],
        event_type: v === 1 ? "jam_session" : "live_band",
        source_url: "https://example.com",
        hidden_reason: null,
        venues: venue,
      });
    });
  }
  const order = (e: EventWithVenue) => `${e.date} ${e.time_start ?? "99"} ${e.id}`;
  return { venues, shows: shows.sort((a, b) => (order(a) < order(b) ? -1 : 1)) };
}

/** How many made-up shows each night has. */
export function sampleCounts(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const e of makeSample().shows) if (isListed(e)) counts[e.date] = (counts[e.date] ?? 0) + 1;
  return counts;
}

/** What the made-up account saved, kept until the tab closes. */
const SAVED_KEY = "backstagemap_sample_saved";

/** Answers every database request on this page from the sample. Reads and writes never leave the browser. */
export function answerWithSample(databaseUrl: string) {
  const { venues, shows } = makeSample();
  const realFetch = window.fetch.bind(window);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  window.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== new URL(databaseUrl).origin) return realFetch(input, init);
    const table = url.pathname.split("/").pop();
    if (table === "bookmarks") {
      const saved: string[] = JSON.parse(sessionStorage.getItem(SAVED_KEY) ?? "[]");
      const keep = (ids: string[]) => sessionStorage.setItem(SAVED_KEY, JSON.stringify(ids));
      if (request.method === "GET") return json(saved.map((id) => ({ shows: shows.find((e) => e.id === id) })).filter((row) => row.shows).reverse());
      if (request.method === "POST") {
        const added: { event_id: string }[] = await request.json();
        keep([...new Set([...saved, ...added.map((row) => row.event_id)])]);
      }
      if (request.method === "DELETE") keep(saved.filter((id) => url.searchParams.get("event_id") !== `eq.${id}`));
    }
    if (request.method !== "GET") return new Response(null, { status: 204 });
    if (table === "event_performers") {
      const link = { spotify_url: null, apple_music_url: null, bandcamp_url: null, youtube_url: null, soundcloud_url: null, website_url: null };
      return json(
        ["Lena Marlow", "Omar Finch", "Mabel Crane"].map((name, i) => ({
          position: i,
          performers: { id: id(3, i), name, kind: "musician", ...link, wikipedia_url: i ? null : "https://en.wikipedia.org/wiki/Main_Page" },
        })),
      );
    }

    const rows: object[] = table === "shows" ? shows : table === "venues" ? venues : [];
    const wanted = rows.filter((row) =>
      [...url.searchParams].every(([column, test]) => {
        const oneOf = test.match(/^in\.\((.*)\)$/)?.[1].split(",");
        if (oneOf) return oneOf.includes(String(row[column as keyof typeof row]));
        const [, how, value] = test.match(/^(eq|gte|lte)\.(.*)$/) ?? [];
        const actual = String(row[column as keyof typeof row]);
        return !how || (how === "eq" ? actual === value : how === "gte" ? actual >= value : actual <= value);
      }),
    );
    const from = Number(url.searchParams.get("offset") ?? 0);
    const page = wanted.slice(from, from + Number(url.searchParams.get("limit") ?? 1000));
    return json(request.headers.get("Accept")?.includes("vnd.pgrst.object") ? (page[0] ?? null) : page);
  };
}
