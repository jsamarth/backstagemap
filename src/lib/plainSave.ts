// Saving a show from a plain page: on this device, or in the account of someone signed in, as in useBookmarks.
// Loaded only when needed, because it brings the database client with it.

import { supabase } from "@/integrations/supabase/client";
import { readAccountShows, saveToAccount, unsaveFromAccount } from "@/lib/accountShows";
import { loadSaved, storeSaved } from "@/lib/deviceShows";
import { countHumanAction, showAnalytics } from "@/lib/humanVisits";
import { withGenres } from "@/lib/readShows";
import type { EventWithVenue } from "@/types";

async function userId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

export async function savedIds(): Promise<string[]> {
  const user = await userId();
  return (user ? await readAccountShows(user) : loadSaved()).map((e) => e.id);
}

/** Throws when it didn't work. */
export async function setSaved(id: string, save: boolean) {
  const user = await userId();
  const before = loadSaved();
  let show = before.find((e) => e.id === id);
  if (user) {
    if (!save) await unsaveFromAccount(user, id);
    else if ((await saveToAccount(user, [id])).length === 0) throw new Error("The show is no longer listed");
  } else {
    if (save) {
      const res = await fetch(`/api/listing?show=${encodeURIComponent(id)}`);
      const found = res.ok ? ((await res.json()) as EventWithVenue | null) : null;
      if (!found) throw new Error(`The show didn't load: ${res.status}`);
      show = withGenres(found);
    }
    // Read again: another tab may have saved something in the meantime.
    const others = loadSaved().filter((e) => e.id !== id);
    if (!storeSaved(save ? [...others, show!] : others)) throw new Error("This browser doesn't keep anything");
  }
  countHumanAction(save ? "save_show" : "unsave_show", show ? showAnalytics(show) : { event_id: id });
}
