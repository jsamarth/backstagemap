// The last check before a listing goes on the site: is it music? The model that reads a venue's
// page also gets asked, but it is busy copying dates and prices, and let "$1 Wing Mondays" through.
// Here a second call looks at nothing else. A listing that isn't music is hidden, not deleted, with
// the reason saved in events.hidden_reason, so a wrong call can be found and undone.

import type OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { jamNames } from "./jams.js";
import { fetchAll } from "./listings.js";
import { isNotAShow } from "./listingFacts.js";
import { isMusicVenue } from "./musicVenues.js";

const MODEL = "gpt-4o-mini";
const CHUNK = 40;
const NEARBY_CHARS = 160;
/** Starts every reason saved here, to tell them from those of the performer check. */
const PREFIX = "Vetting: ";

const MUSIC_KINDS = ["act", "dj_or_dance_party", "jam_or_open_mic", "karaoke", "concert_or_other_music"] as const;
const OTHER_KINDS = [
  "food_or_drink",
  "trivia_or_games",
  "comedy",
  "theater_or_variety",
  "film_or_tv",
  "talk_or_reading",
  "class_or_workshop",
  "sports",
  "holiday_or_party_without_music",
  "art_or_market",
  "private_or_notice",
  "other_not_music",
] as const;
type Kind = (typeof MUSIC_KINDS)[number] | (typeof OTHER_KINDS)[number] | "unclear";
const KINDS: readonly string[] = [...MUSIC_KINDS, ...OTHER_KINDS, "unclear"];

export type Candidate = {
  event_name: string;
  artist_name?: string | null;
  event_type: string;
  description?: string | null;
  genres?: string[] | null;
  /** What is known about who plays, when a performer is a confirmed musician. */
  notes?: string[];
};

/** Names that settle it, whatever the model says. */
const SURE_MUSIC =
  /\b(?:live (?:music|band|jazz)|karaoke|djs?|open decks|jam session|open jam|seisi[uú]n|(?:big |house )?band|trio|quartet|quintet|sextet|nonet|orchestra|philharmonic|album release|record release)\b/i;

/** The page's words around a name. */
export function nearby(name: string, page: string): string {
  const at = page.toLowerCase().indexOf(name.toLowerCase());
  if (at < 0) return "";
  return page
    .slice(Math.max(0, at - NEARBY_CHARS / 2), at + name.length + NEARBY_CHARS)
    .replace(/\s+/g, " ")
    .trim();
}

/** Why a listing is hidden, or null to show it. */
export function vetReason(show: Candidate, kind: string, words: string | null, venueName: string): string | null {
  const because = (what: string) => `${PREFIX}${what.replace(/_/g, " ")}${words ? ` ("${words}")` : ""}`.slice(0, 300);
  if (isNotAShow(show.event_name)) return because("not a show");
  if ((MUSIC_KINDS as readonly string[]).includes(kind)) return null;
  const hasMusician = (show.notes ?? []).length > 0;
  if (SURE_MUSIC.test(show.event_name) || hasMusician) return null;
  // Nothing says what it is. A music venue gets the benefit of the doubt, a bar doesn't.
  if (kind === "unclear") return isMusicVenue(venueName) || (show.genres ?? []).length > 0 ? null : because("no sign of music");
  return because(kind);
}

export const vettingPrompt = `You check listings for a website that shows ONLY music events in New York City. For each numbered listing, say what kind of event it is.

Music kinds:
- act: a band, singer, musician or ensemble playing. A calendar of a place that books shows often gives only the name of the act, such as "Herb Lore" or "Tired Horses / Lumens": that is an act.
- dj_or_dance_party: DJs, club nights, raves, dance parties.
- jam_or_open_mic: music jams, and open mics that take music.
- karaoke: any karaoke.
- concert_or_other_music: concerts, recitals, opera, tributes, music festivals, album listening sessions, parties where the listing names live music or a DJ.

Not music:
- food_or_drink: specials, happy hours, tastings, brunches and dinners with no music named, such as "$1 Wing Mondays".
- trivia_or_games, comedy (including stand-up comedians and comedy open mics), theater_or_variety (plays, musicals, drag bingo, magic, puppets, improv, variety), film_or_tv, talk_or_reading (talks, podcasts, poetry, storytelling), class_or_workshop (including dance classes), sports (including watch parties), art_or_market, private_or_notice (closures, private events, headings, "tickets").
- holiday_or_party_without_music: only a holiday or a party, with no music, DJ, act or dancing named in the listing.
- other_not_music: anything else that isn't music.

Use "unclear" when the listing doesn't show whether there is music. Never assume music because the place is a bar.
Judge each listing by its own words, not by the ones next to it. You may use what you know about a named performer, for example that someone is a stand-up comedian.
- words: copy up to 8 words from the listing that decided it, or null.
Return every listing once, with its number.`;

const vetTool = {
  type: "function" as const,
  function: {
    name: "report_kinds",
    description: "Report what kind of event each listing is",
    parameters: {
      type: "object",
      required: ["listings"],
      properties: {
        listings: {
          type: "array",
          items: {
            type: "object",
            required: ["number", "words", "kind"],
            properties: {
              number: { type: "integer" },
              words: { type: ["string", "null"] },
              kind: { type: "string", enum: [...KINDS] },
            },
          },
        },
      },
    },
  },
};

function describe(show: Candidate, i: number, page: string): string {
  const facts = [
    `${i + 1}. ${show.event_name}`,
    show.artist_name && show.artist_name !== show.event_name ? `performer: ${show.artist_name}` : "",
    show.description ? `description: ${show.description.replace(/\s+/g, " ").slice(0, 200)}` : "",
    show.notes?.length ? `known about the performer: ${show.notes.slice(0, 2).join("; ")}` : "",
  ];
  const around = nearby(show.event_name, page);
  if (around) facts.push(`on the page: ${around}`);
  return facts.filter(Boolean).join("\n   ");
}

/**
 * Checks shows by name, so that a weekly night is asked about once. Returns the reason to hide each
 * one, or null to show it. A show the model skipped is left out. Throws when the model can't be asked.
 */
export async function vetShows(
  openai: OpenAI,
  venueName: string,
  shows: Candidate[],
  page = "",
): Promise<Map<string, string | null>> {
  const byName = [...new Map(shows.map((s) => [s.event_name, s])).values()];
  const reasons = new Map<string, string | null>();
  const ask = (list: Candidate[]) => {
    const chunks = Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));
    return Promise.all(chunks.map(askChunk));
  };
  const askChunk = async (chunk: Candidate[]) => {
    const completion = await openai.chat.completions.create(
      {
        model: MODEL,
        temperature: 0,
        messages: [
          { role: "system", content: vettingPrompt },
          {
            role: "user",
            content: `Venue: ${venueName}${isMusicVenue(venueName) ? " (a known music venue)" : ""}\n\n${chunk.map((s, i) => describe(s, i, page)).join("\n")}`,
          },
        ],
        tools: [vetTool],
        tool_choice: { type: "function", function: { name: "report_kinds" } },
      },
      { timeout: 30_000, maxRetries: 1 },
    );
    const call = completion.choices[0]?.message?.tool_calls?.[0];
    let said: unknown = null;
    try {
      if (call?.type === "function") said = (JSON.parse(call.function.arguments) as { listings?: unknown }).listings;
    } catch {
      // Cut off or malformed: these stay unchecked.
    }
    for (const row of Array.isArray(said) ? (said as { number?: unknown; kind?: unknown; words?: unknown }[]) : []) {
      const show = chunk[Number(row?.number) - 1];
      const kind = String(row?.kind) as Kind;
      if (!show || !KINDS.includes(kind)) continue;
      reasons.set(
        show.event_name,
        vetReason(show, kind, typeof row.words === "string" && row.words ? row.words : null, venueName),
      );
    }
  };
  await ask(byName);
  if (byName.length > 0 && reasons.size === 0) throw new Error("The vetting model gave no answer");
  // On a long list the model sometimes skips a few, so those are asked about once more.
  const skipped = byName.filter((s) => !reasons.has(s.event_name));
  if (skipped.length > 0) await ask(skipped);
  return reasons;
}

/**
 * The hidden_reason to save. The performer check hides shows too, and its reasons stay. Without a
 * new answer the saved one stands.
 */
export function mergeReason(saved: string | null, vetted: string | null | undefined): string | null {
  if (saved && !saved.startsWith(PREFIX)) return saved;
  return vetted === undefined ? saved : vetted;
}

/** Notes that this venue's shows were all vetted, as of the time its scrape was saved. */
export async function recordVetting(supabase: SupabaseClient, venueId: string, at: string) {
  const { error } = await supabase
    .from("scrape_logs")
    .insert({ venue_id: venueId, workflow: "vetting", status: "success", created_at: at });
  if (error) console.warn(`[vetting] log failed for ${venueId}: ${error.message}`);
}

type SavedShow = Candidate & {
  id: string;
  venue_id: string;
  hidden_reason: string | null;
  event_performers: { performers: { kind: string; description: string | null } | null }[];
};

const LOG_DAYS = 40;
/** Move this up after changing the prompt or the rules, to vet every venue again. */
const RULES_SINCE = "2026-12-28T19:00:00.000Z";

/**
 * Vets the shows of venues whose last scrape wasn't fully vetted: those scraped before this step
 * existed, and any where the model didn't answer. Reads only our own database, not the venue.
 */
export async function vetBacklog(
  supabase: SupabaseClient,
  openai: OpenAI,
  today: string,
  { budgetMs = 240_000, concurrency = 5 } = {},
) {
  const began = Date.now();
  const since = new Date(began - LOG_DAYS * 86_400_000).toISOString();
  const [shows, venues, logs] = await Promise.all([
    fetchAll<SavedShow>((from, to) =>
      supabase
        .from("events")
        .select(
          "id, venue_id, event_name, artist_name, event_type, description, genres, hidden_reason, event_performers(performers(kind, description))",
        )
        .gte("date", today)
        .order("id")
        .range(from, to)
        .returns<SavedShow[]>(),
    ),
    fetchAll<{ id: string; name: string; extracted_at: string | null }>((from, to) =>
      supabase.from("venues").select("id, name, extracted_at").order("id").range(from, to),
    ),
    fetchAll<{ venue_id: string | null; created_at: string }>((from, to) =>
      supabase
        .from("scrape_logs")
        .select("venue_id, created_at")
        .eq("workflow", "vetting")
        .gte("created_at", since)
        .order("created_at")
        .order("id")
        .range(from, to),
    ),
  ]);
  const vettedAt = new Map(logs.map((l) => [l.venue_id, Date.parse(l.created_at)]));
  const byVenue = new Map<string, SavedShow[]>();
  for (const show of shows) {
    // Jams checked by hand don't need it.
    if (jamNames(show.venue_id).includes(show.event_name)) continue;
    byVenue.set(show.venue_id, [...(byVenue.get(show.venue_id) ?? []), show]);
  }
  const isDue = (v: { id: string; extracted_at: string | null }) => {
    const vetted = vettedAt.get(v.id);
    return vetted === undefined || vetted < Date.parse(v.extracted_at ?? RULES_SINCE) || vetted < Date.parse(RULES_SINCE);
  };
  const due = venues.filter((v) => byVenue.has(v.id) && isDue(v));

  const summary = { due: due.length, vetted: 0, failed: 0, hidden: [] as string[], shown: [] as string[] };
  const queue = [...due];
  const worker = async () => {
    while (queue.length > 0 && Date.now() - began < budgetMs) {
      const venue = queue.shift()!;
      const rows = byVenue.get(venue.id)!;
      try {
        const reasons = await vetShows(
          openai,
          venue.name,
          rows.map((r) => ({
            ...r,
            notes: r.event_performers.flatMap(({ performers: p }) =>
              p?.kind === "musician" && p.description ? [p.description] : [],
            ),
          })),
        );
        const changes = new Map<string | null, string[]>();
        for (const row of rows) {
          const reason = mergeReason(row.hidden_reason, reasons.get(row.event_name));
          if (reason === row.hidden_reason) continue;
          changes.set(reason, [...(changes.get(reason) ?? []), row.id]);
          const line = `${venue.name}: ${row.event_name}${reason ? ` | ${reason}` : ""}`;
          const list = reason ? summary.hidden : summary.shown;
          if (!list.includes(line)) list.push(line);
        }
        for (const [hidden_reason, ids] of changes) {
          for (let i = 0; i < ids.length; i += 100) {
            const { error } = await supabase
              .from("events")
              .update({ hidden_reason })
              .in("id", ids.slice(i, i + 100));
            if (error) throw new Error(error.message);
          }
        }
        await recordVetting(supabase, venue.id, new Date(began).toISOString());
        summary.vetted++;
      } catch (err) {
        summary.failed++;
        console.warn(`[vetting] ${venue.name}: ${(err as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return summary;
}
