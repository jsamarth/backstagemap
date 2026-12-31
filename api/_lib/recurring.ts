// Shows that repeat. What an event's dates share, such as its genre and price, is stored once in the
// recurring_events table (supabase/migrations/20261229000000_recurring_events.sql). Every date keeps its
// own row in events, and the views `shows` and `show_details` put the two back together for reading.

import type { SupabaseClient } from "@supabase/supabase-js";
import { PRICES_SINCE } from "./showPrices.js";

/** Goes with every full write of a show: its own details count until foldRecurring() finds what is shared. */
export const ALL_ITS_OWN = { own_details: ["artist", "description", "type", "genres", "price", "source"] };

/** Moves what the dates of an event share to one place. Does nothing until its migration has run. */
export async function foldRecurring(supabase: SupabaseClient) {
  // Amounts from before the price rules were corrected are dropped date by date, so those dates wait.
  const { data, error } = await supabase.rpc("fold_recurring_events", { p_parsed_since: PRICES_SINCE });
  if (error?.code === "PGRST202") return { skipped: "20261229010000_fold_recurring_events.sql hasn't run" };
  if (error) throw new Error(`Folding recurring events failed: ${error.message}`);
  return data as { events: number; dates_changed: number; events_removed: number };
}

/** Saves a genre where it is stored: on the event that these dates share, or on the date. */
export async function setGenres(supabase: SupabaseClient, ids: string[], genres: string[]) {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await supabase.rpc("set_genres", { p_ids: ids.slice(i, i + 100), p_genres: genres });
    if (error) throw new Error(error.message);
  }
}
