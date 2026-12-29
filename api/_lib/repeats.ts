// The same show listed twice: by two venues that share a calendar, or by one venue whose pages name
// it differently. One copy is hidden, not deleted, with the reason in events.hidden_reason.

import type { SupabaseClient } from "@supabase/supabase-js";
import { weeklyDay } from "./listingFacts.js";
import { fetchAll } from "./listings.js";
import { normalizeName } from "./scrapeRules.js";
import { isUnplaced, listsNoShows, scheduleOf } from "./venueRules.js";

/** Starts every reason saved here. */
const PREFIX = "Repeat: ";

/** Venues that share a calendar. The show stays on the pin of `keep`. */
const SHARED: { keep: string; copy: string; names: string }[] = [
  // Zone One is a room inside Elsewhere.
  { keep: "aa376d70-3d11-4664-88c6-21b9c8217f6b", copy: "7e9a283a-cea7-4505-912b-9044fb5bb2c6", names: "Elsewhere" },
  // nublu.net puts its program at 151 Avenue C, not at Nublu Classic. Checked 2026-12-28.
  { keep: "a80c5b1b-876b-4e86-8f74-674797e3f9c1", copy: "e21ba23b-5091-45ca-bead-73affae80f38", names: "Nublu" },
  // Both are at 85 E 4th St.
  { keep: "d543cad7-40ea-4c6f-8df5-bb1ac7e37dde", copy: "5ba70d80-42a8-4544-8612-9515053483da", names: "The Red Room at KGB" },
];

export type RepeatRow = {
  id: string;
  venue_id: string;
  event_name: string;
  date: string;
  time_start: string | null;
  hidden_reason: string | null;
  parsed_at?: string | null;
};

/** Words that tell tickets for one show apart, not shows. */
const TICKET = /\b(?:\d day )?(?:residency |weekend )?(?:pass|tickets?)\b/;
const FILLER = new Set(["the", "a", "an", "and", "with", "w", "at", "in", "live", "presents", "feat", "ft"]);

const wordsOf = (name: string) => new Set(normalizeName(name).split(" ").filter((w) => w && !FILLER.has(w)));
/** The one name we give a night that a venue's pages call differently, such as Idaho's Old-Thyme Jam. */
const nameOf = (r: RepeatRow) => scheduleOf(r.venue_id, r.event_name)?.as ?? r.event_name;
const minutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h < 5 ? h + 24 : h) * 60 + m;
};

/** Whether one listing's name is all in the other's, at about the same time. */
function isSameShow(a: RepeatRow, b: RepeatRow): boolean {
  const [short, long] = [wordsOf(nameOf(a)), wordsOf(nameOf(b))].sort((x, y) => x.size - y.size);
  if (short.size === 0 || ![...short].every((w) => long.has(w))) return false;
  if (!a.time_start || !b.time_start) return true;
  // One page says when "Showtime Fridays" opens, another when it fills up.
  if (short.size >= 2 && weeklyDay(a.event_name) && weeklyDay(a.event_name) === weeklyDay(b.event_name)) return true;
  const apart = Math.abs(minutes(a.time_start) - minutes(b.time_start));
  // Doors and showtime are often listed as two shows. One word, such as "Karaoke", is too little to tell.
  return apart === 0 || (apart <= 60 && short.size >= 2);
}

/** The better listing first: one that isn't a ticket type, has a time, and says more. */
function better(a: RepeatRow, b: RepeatRow): number {
  const isTicket = (r: RepeatRow) => Number(TICKET.test(normalizeName(r.event_name)));
  return (
    isTicket(a) - isTicket(b) ||
    Number(nameOf(a) !== a.event_name) - Number(nameOf(b) !== b.event_name) ||
    Number(!a.time_start) - Number(!b.time_start) ||
    wordsOf(b.event_name).size - wordsOf(a.event_name).size ||
    a.id.localeCompare(b.id)
  );
}

/** The rows to hide, with the reason. Rows hidden for another reason don't count. */
export function findRepeats(rows: RepeatRow[]): Map<string, string> {
  const shown = rows.filter((r) => !r.hidden_reason || r.hidden_reason.startsWith(PREFIX));
  const found = new Map<string, string>();

  const key = (venue: string, r: RepeatRow) => `${venue}|${r.date}|${r.time_start}|${normalizeName(r.event_name)}`;
  const keys = new Set(shown.map((r) => key(r.venue_id, r)));
  for (const r of shown) {
    const shared = SHARED.find((s) => s.copy === r.venue_id && keys.has(key(s.keep, r)));
    if (shared) found.set(r.id, `${PREFIX}also listed at ${shared.names}`);
    else if (listsNoShows({ id: r.venue_id })) found.set(r.id, `${PREFIX}not at this place`);
    else if (isUnplaced(r.venue_id, r.parsed_at ?? null)) found.set(r.id, `${PREFIX}from a calendar shared with other venues`);
  }

  const nights = new Map<string, RepeatRow[]>();
  for (const r of shown) {
    if (found.has(r.id)) continue;
    const night = `${r.venue_id}|${r.date}`;
    nights.set(night, [...(nights.get(night) ?? []), r]);
  }
  for (const night of nights.values()) {
    const kept: RepeatRow[] = [];
    for (const r of [...night].sort(better)) {
      const twin = kept.find((k) => isSameShow(k, r));
      if (twin) found.set(r.id, `${PREFIX}same show as "${twin.event_name}"`.slice(0, 300));
      else kept.push(r);
    }
  }
  return found;
}

/** Hides repeats among upcoming shows, and shows a row again once the other copy is gone. */
export async function hideRepeats(supabase: SupabaseClient, today: string) {
  const rows = await fetchAll<RepeatRow>((from, to) =>
    supabase
      .from("events")
      .select("id, venue_id, event_name, date, time_start, hidden_reason, parsed_at")
      .gte("date", today)
      .order("id")
      .range(from, to),
  );
  const repeats = findRepeats(rows);
  const summary = { hidden: [] as string[], shown: [] as string[] };
  for (const row of rows) {
    const reason = repeats.get(row.id) ?? null;
    if (reason === row.hidden_reason || (!reason && !row.hidden_reason?.startsWith(PREFIX))) continue;
    const { error } = await supabase.from("events").update({ hidden_reason: reason }).eq("id", row.id);
    if (error) throw new Error(`Hiding repeats failed: ${error.message}`);
    (reason ? summary.hidden : summary.shown).push(`${row.date} ${row.event_name}${reason ? ` | ${reason}` : ""}`);
  }
  return summary;
}
