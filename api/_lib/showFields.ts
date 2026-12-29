// The columns the site reads, shared by the app and api/shows.ts so both return the same shows.

export const VENUE_FIELDS = "id, name, address, neighborhood, latitude, longitude, website_url";
/** `description` is left out: it can be the venue's own copyrighted text. */
export const SHOW_FIELDS =
  "id, venue_id, recurring_id, event_name, artist_name, date, time_start, time_end, later_times, price_type, price_amount, price_confidence, genres, event_type, source_url, hidden_reason";
