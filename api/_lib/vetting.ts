// The last check before a listing goes on the site: is it music? The model that reads a venue's
// page also gets asked, but it is busy copying dates and prices, and let "$1 Wing Mondays" through.
// Here a second call looks at nothing else. A listing that isn't music is hidden, not deleted, with
// the reason saved in events.hidden_reason, so a wrong call can be found and undone.

import type OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { jamNames } from "./jams.js";
import { fetchAll, fetchOfVenues } from "./listings.js";
import { genresIn, isNotAShow } from "./listingFacts.js";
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
  /** Why the performer check hid it. */
  hidden_reason?: string | null;
};

/**
 * The performer check also hides a show when its performer's name belongs to an actor or a comedian,
 * though the listing says nothing of the kind. A jazz bassist can share a name with an actress, so
 * the vetting model hears of the match and decides.
 */
const NAME_MATCH = /^Not a music show\. Evidence: /;

/** Names that settle it, whatever the model says. */
const SURE_MUSIC =
  /\b(?:live (?:music|band|jazz)|karaoke|djs?|open decks|jam session|open jam|piano bar|seisi[uú]n|(?:big |house )?band|trio|quartet|quintet|sextet|nonet|orchestra|philharmonic|album release|record release)\b/i;

/** Performers checked by hand that the model takes for musicians: five comedians and a former CIA officer. */
const NOT_MUSICIANS = /\b(?:geoffrey asmus|jay jurden|john kiriakou|shitzprobe|timmy no brakes|wally baram|zainab johnson)\b/i;

/** Shows checked by hand that aren't music, though their names don't say so: improv, drag, variety and storytelling. */
const NOT_MUSIC_SHOWS = /^(?:haus jam|red lantern district|paper kraine|isaac oliver\b.*)$/i;

/**
 * Earlier answers that stand. Asked again, the model sometimes takes a comedian it knew for an act.
 * "No sign of music" and holidays aren't here, because the page may name the music later.
 */
const SETTLED = /^Vetting: (?:comedy|theater or variety|film or tv|talk or reading|class or workshop)\b/;

/** The page's words around a name. */
export function nearby(name: string, page: string): string {
  const at = page.toLowerCase().indexOf(name.toLowerCase());
  if (at < 0) return "";
  return page
    .slice(Math.max(0, at - NEARBY_CHARS / 2), at + name.length + NEARBY_CHARS)
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Whether a place mostly has music, from the kinds of all its shows. A nightclub's "New Year's Eve"
 * is a night of music even when its page doesn't say so. A cocktail bar's may be only a toast.
 */
export function booksMusic(venueName: string, kinds: string[]): boolean {
  if (isMusicVenue(venueName) || /\bnight ?club\b/i.test(venueName)) return true;
  const music = kinds.filter((k) => (MUSIC_KINDS as readonly string[]).includes(k)).length;
  return kinds.length >= 4 && music / kinds.length >= 0.6;
}

/** Why a listing is hidden, or null to show it. */
export function vetReason(show: Candidate, kind: string, words: string | null, atMusicPlace: boolean): string | null {
  const because = (what: string) => `${PREFIX}${what.replace(/_/g, " ")}${words ? ` ("${words}")` : ""}`.slice(0, 300);
  if (isNotAShow(show.event_name)) return because("not a show");
  if (NOT_MUSICIANS.test(show.event_name)) return because("not a musician");
  if (NOT_MUSIC_SHOWS.test(show.event_name.trim())) return because("theater or variety");
  const isSure = SURE_MUSIC.test(show.event_name) || (show.notes ?? []).length > 0;
  const isMusic = (MUSIC_KINDS as readonly string[]).includes(kind);
  if ((isMusic || kind === "unclear") && !isSure && SETTLED.test(show.hidden_reason ?? "")) return show.hidden_reason!;
  if (isMusic || isSure) return null;
  const isDj = show.event_type === "dj";
  // Nothing says what it is. A place that books music gets the benefit of the doubt, a bar doesn't.
  if (kind === "unclear") {
    // A singer often shares a name with an actress, and a comedian is usually the comedian.
    const match = show.hidden_reason ?? "";
    const doubted = NAME_MATCH.test(match) && /comedian|podcast|magician/i.test(match);
    return ((atMusicPlace || isDj) && !doubted) || (show.genres ?? []).length > 0 ? null : because("no sign of music");
  }
  if (atMusicPlace && (kind === "holiday_or_party_without_music" || (kind === "food_or_drink" && isDj))) return null;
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
- food_or_drink: specials, happy hours without a DJ or act, tastings, brunches and dinners with no music named, such as "$1 Wing Mondays".
- trivia_or_games, comedy (including stand-up comedians and comedy open mics), theater_or_variety (plays, musicals, drag shows, magic, mind reading, puppets, improv, variety), film_or_tv, talk_or_reading (talks, interviews, podcasts, poetry, storytelling), class_or_workshop (including dance classes and line dancing lessons), sports (including watch parties), art_or_market, private_or_notice (closures, private events, headings, "tickets").
- holiday_or_party_without_music: only a holiday or a party, with no music, DJ, act or dancing named in the listing. "New Year's Eve with Summer Fling" and "Ana Ruiz (NYE Party)" name an act, so they are acts.
- other_not_music: something else that you can name and that isn't music. A name you don't know, on a calendar of shows, is an act or "unclear", never this.

Use "unclear" when the listing doesn't show whether there is music. Never assume music because the place is a bar.
Judge each listing by its own words, not by the ones next to it. You may use what you know about a named performer, for example that someone is a stand-up comedian. When a listing says that someone with the performer's name is an actor or something else, it can be another person: at a jazz club or a concert hall it usually is, and the show is an act. A comedian or podcaster at a theater usually is that person.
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
    NAME_MATCH.test(show.hidden_reason ?? "")
      ? `someone with this name, maybe another person: ${show.hidden_reason!.replace(NAME_MATCH, "").slice(0, 150)}`
      : "",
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
  const answers = new Map<string, { kind: Kind; words: string | null }>();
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
    console.info(JSON.stringify({ workflow: "scrape", stage: "vet_model", venue: venueName, model: MODEL, candidates: chunk.length, usage: completion.usage }));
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
      // The model sometimes writes the word null.
      const words = typeof row.words === "string" && row.words && row.words !== "null" ? row.words : null;
      answers.set(show.event_name, { kind, words });
    }
  };
  await ask(byName);
  if (byName.length > 0 && answers.size === 0) throw new Error("The vetting model gave no answer");
  // On a long list the model sometimes skips a few, so those are asked about once more.
  const skipped = byName.filter((s) => !answers.has(s.event_name));
  if (skipped.length > 0) await ask(skipped);
  const atMusicPlace = booksMusic(
    venueName,
    [...answers.values()].map((a) => a.kind),
  );
  return new Map(
    byName.flatMap((s) => {
      const answer = answers.get(s.event_name);
      return answer ? [[s.event_name, vetReason(s, answer.kind, answer.words, atMusicPlace)]] : [];
    }),
  );
}

/**
 * The hidden_reason to save. The performer check hides shows too, and its reasons stay, except one
 * that rests on a name alone. Without a new answer the saved one stands.
 */
export function mergeReason(saved: string | null, vetted: string | null | undefined): string | null {
  if (saved && !saved.startsWith(PREFIX) && !NAME_MATCH.test(saved)) return saved;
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
const RULES_SINCE = "2026-12-29T22:30:00.000Z";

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
  const [venues, logs] = await Promise.all([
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
  const isDue = (v: { id: string; extracted_at: string | null }) => {
    const vetted = vettedAt.get(v.id);
    return vetted === undefined || vetted < Date.parse(v.extracted_at ?? RULES_SINCE) || vetted < Date.parse(RULES_SINCE);
  };
  const maybeDue = venues.filter(isDue);
  const shows = await fetchOfVenues<SavedShow>(maybeDue.map((v) => v.id), (ids, from, to) =>
    supabase
      .from("show_details")
      .select(
        "id, venue_id, event_name, artist_name, event_type, description, hidden_reason, event_performers(performers(kind, description))",
      )
      .in("venue_id", ids)
      .gte("date", today)
      .order("id")
      .range(from, to)
      .returns<SavedShow[]>(),
  );
  const byVenue = new Map<string, SavedShow[]>();
  for (const show of shows) {
    // Jams checked by hand don't need it.
    if (jamNames(show.venue_id).includes(show.event_name)) continue;
    byVenue.set(show.venue_id, [...(byVenue.get(show.venue_id) ?? []), show]);
  }
  const due = maybeDue.filter((v) => byVenue.has(v.id));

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
            // The saved genres can be a judgment, so only the listing's own words count here.
            genres: genresIn(r.event_name, r.artist_name, r.description),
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
        if (rows.every((r) => reasons.has(r.event_name))) {
          await recordVetting(supabase, venue.id, new Date(began).toISOString());
          summary.vetted++;
        } else summary.failed++;
      } catch (err) {
        summary.failed++;
        console.warn(`[vetting] ${venue.name}: ${(err as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return summary;
}
