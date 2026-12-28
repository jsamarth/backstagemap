// The shows someone keeps in their account: the `bookmarks` table, where row-level security gives each
// person only their own rows. Deleting the account, or a show, deletes the rows with it.

import { supabase } from "@/integrations/supabase/client";
import { readShows } from "@/lib/readShows";
import type { EventWithVenue } from "@/types";

const BATCH = 100; // Ids go in the address, which can't be endless.
const UUID = /^[0-9a-f-]{36}$/i;

/** Oldest save first, with the details as they are listed now. */
export async function readAccountShows(userId: string): Promise<EventWithVenue[]> {
  const shows = await readShows(async (columns) => {
    const { data, error } = await supabase
      .from("bookmarks")
      .select(`events!inner(${columns})`)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .returns<{ events: EventWithVenue }[]>();
    if (error) throw error;
    return data.map((row) => row.events).reverse();
  });
  return shows.filter((e) => !e.hidden_reason);
}

/** Saves the shows that are still listed, and returns their ids. Saving one twice changes nothing. */
export async function saveToAccount(userId: string, ids: string[]): Promise<string[]> {
  const wanted = ids.filter((id) => UUID.test(id));
  const saved: string[] = [];
  for (let i = 0; i < wanted.length; i += BATCH) {
    const { data, error } = await supabase.from("events").select("id").in("id", wanted.slice(i, i + BATCH));
    if (error) throw error;
    if (data.length === 0) continue;
    const added = await supabase
      .from("bookmarks")
      .upsert(data.map(({ id }) => ({ user_id: userId, event_id: id })), { onConflict: "user_id,event_id", ignoreDuplicates: true });
    if (added.error) throw added.error;
    saved.push(...data.map(({ id }) => id));
  }
  return saved;
}

export async function unsaveFromAccount(userId: string, id: string) {
  const { error } = await supabase.from("bookmarks").delete().eq("user_id", userId).eq("event_id", id);
  if (error) throw error;
}
