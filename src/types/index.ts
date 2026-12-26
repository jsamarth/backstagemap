import type { Tables } from "@/integrations/supabase/types";
import { z } from 'zod'

/** What the site reads about a venue. */
export type Venue = Pick<
  Tables<"venues">,
  "id" | "name" | "address" | "neighborhood" | "latitude" | "longitude" | "website_url"
>;
export const VENUE_COLUMNS = "id, name, address, neighborhood, latitude, longitude, website_url";
/** What the site reads about a show. `description` is left out: it can be the venue's own copyrighted text. */
export type Event = Pick<
  Tables<"events">,
  | "id" | "venue_id" | "event_name" | "artist_name" | "date" | "time_start" | "time_end"
  | "later_times" | "price_type" | "price_amount" | "price_confidence" | "genres" | "event_type" | "source_url" | "hidden_reason"
>;
export const EVENT_COLUMNS =
  "id, venue_id, event_name, artist_name, date, time_start, time_end, later_times, price_type, price_amount, price_confidence, genres, event_type, source_url, hidden_reason";
/** The same without the columns that the show_facts and price_confidence migrations add. */
export const EVENT_COLUMNS_BEFORE_SHOW_FACTS = EVENT_COLUMNS.replace(" later_times,", "").replace(" genres,", "").replace(" price_confidence,", "");
export type Bookmark = Tables<"bookmarks">;

export type EventWithVenue = Event & {
  venues: Venue;
};

export type EventTypeKey = "live_band" | "dj" | "open_mic" | "jam_session";
export type PriceTypeKey = "free" | "cover" | "ticketed";

/** The genres the scraper can store in events.genres (api/_lib/listingFacts.ts), and their names. */
export const GENRE_LABELS: Record<string, string> = {
  jazz: "Jazz",
  blues: "Blues",
  rock: "Rock",
  punk_metal: "Punk / metal",
  indie: "Indie",
  pop: "Pop",
  electronic: "Electronic",
  hip_hop: "Hip-hop",
  rnb_soul: "R&B / soul",
  latin: "Latin",
  folk_country: "Folk / country",
  classical: "Classical",
  global: "Global",
};

// Shape of data returned by GPT-4o before upsert into `events`
export type ExtractedEvent = {
  event_name:     string
  artist_name:    string | null
  date:           string           // YYYY-MM-DD
  time_start:     string | null    // HH:MM 24-hour
  time_end:       string | null    // HH:MM 24-hour
  price_type:     PriceTypeKey
  price_amount:   number | null
  description:    string | null
  event_type:     EventTypeKey
  is_music_event: boolean
}

export const ExtractedEventSchema = z.object({
  event_name:     z.string().min(1).max(200),
  artist_name:    z.string().max(200).nullish(),
  date:           z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time_start:     z.string().regex(/^\d{2}:\d{2}$/).nullish(),
  time_end:       z.string().regex(/^\d{2}:\d{2}$/).nullish(),
  price_type:     z.enum(['free', 'cover', 'ticketed']),
  price_amount:   z.number().min(0).max(10000).nullish(),
  description:    z.string().max(1000).nullish(),
  event_type:     z.enum(['live_band', 'dj', 'open_mic', 'jam_session']),
  is_music_event: z.boolean(),
})

// Row type for `scrape_logs` table (not yet in generated types)
export type ScrapeLog = {
  id:         string
  venue_id:   string | null
  workflow:   'discovery' | 'html_scrape' | 'ai_parse' | 'freshness_reset'
  status:     'success' | 'failure'
  error:      string | null
  created_at: string
}
