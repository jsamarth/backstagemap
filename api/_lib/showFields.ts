// The columns the site reads, shared by the app and api/shows.ts so both return the same shows.

export const VENUE_FIELDS = "id, name, address, neighborhood, latitude, longitude, website_url";
/** `description` is left out: it can be the venue's own copyrighted text. */
export const SHOW_FIELDS_BEFORE_MINIMUM =
  "id, venue_id, recurring_id, event_name, artist_name, date, time_start, time_end, later_times, price_type, price_amount, price_confidence, genres, event_type, source_url, hidden_reason";

export const MINIMUM_SPEND_FIELDS = ", minimum_spend_required, minimum_spend_amount";

export const SHOW_FIELDS = SHOW_FIELDS_BEFORE_MINIMUM + MINIMUM_SPEND_FIELDS;
export async function withShowFields<T>(run: (fields: string) => Promise<T>, fields = SHOW_FIELDS): Promise<T> {
  try { return await run(fields); } catch (error) {
    const err = error as { code?: string; message?: string };
    if (!["42703", "42501", "PGRST204"].includes(err.code ?? "") || !err.message?.includes("minimum_spend")) throw error;
    return run(fields.replace(MINIMUM_SPEND_FIELDS, ""));
  }
}
