// Decides the one most likely genre of each show. A model reads everything we know about the show
// and must point to the words that say so. This file checks that those words are really there, so
// a show without evidence gets no genre instead of a guess.
//
// Spotify isn't a source: its API no longer lists genres, and its terms forbid building on its data.

import type OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { GENRES, genresIn, isNamedAct, quotable, type Genre } from "./listingFacts.js";
import { jamNames } from "./jams.js";
import { fetchAll, fetchOfVenues } from "./listings.js";
import { fallbackGenres } from "./musicVenues.js";
import { setGenres } from "./recurring.js";

const MODEL = "gpt-4o-mini";
const CHUNK = 25;
const AROUND_CHARS = 600;
const OWN_PAGE_CHARS = 1200;

/** Move this up after changing the prompt or the rules, to judge every coming show again. */
export const GENRES_SINCE = "2026-12-28T20:30:00.000Z";

/** Move this up after changing what stands() refuses, so that the catch-up judges those shows once more. */
const STANDS_SINCE = "2026-12-31T00:30:00.000Z";

export type Listing = {
  event_name: string;
  artist_name?: string | null;
  event_type: string;
  description?: string | null;
  /** The page's own words for the kind of music. */
  genre_words?: string | null;
  /** The listing's part of the calendar page, from around(). */
  onCalendar?: string;
  /** The start of the show's own page, from aboutShow(). */
  onOwnPage?: string;
  /** What the act's own website says about its music, from aboutAct(). */
  onActsSite?: string;
  /** The acts on it that Wikidata or MusicBrainz know, each with what they say. */
  acts?: Act[];
};

export type Act = {
  name: string;
  note: string;
  /** What Wikidata or MusicBrainz file the act under, most fitting first. */
  genres: Genre[];
};

// ── Evidence ───────────────────────────────────────────────────────────────────

const tidy = (s: string) =>
  s
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[\s()[\]]*\n[\s()[\]]*/g, " | ")
    .replace(/\s+/g, " ")
    .trim();

/** What a calendar says below a show's name, up to the next show's name, so that a neighbour's genre isn't taken for this one's. */
export function around(name: string, page: string, otherNames: string[]): string {
  const lower = page.toLowerCase();
  const own = name.toLowerCase();
  const at = lower.indexOf(own);
  if (at < 0) return "";
  const from = at + own.length;
  const ends = otherNames
    .map((n) => n.toLowerCase())
    .filter((n) => n.length >= 3 && n !== own && !own.includes(n))
    .map((n) => lower.indexOf(n, from))
    .filter((i) => i >= 0);
  return tidy(page.slice(from, Math.min(from + AROUND_CHARS, ...ends)));
}

/** What a show's own page says about it, without the menu above its name and most of the footer below. */
export function aboutShow(name: string, page: string): string {
  const lower = page.toLowerCase();
  // The first mention is often the page's title, above the menu.
  const first = lower.indexOf(name.toLowerCase());
  const second = first < 0 ? -1 : lower.indexOf(name.toLowerCase(), first + name.length);
  return tidy(page.slice(Math.max(0, second >= 0 && second < 4000 ? second : first))).slice(0, OWN_PAGE_CHARS);
}

/** What an act's own website says about its music. Empty when the page isn't about this act or names no genre. */
export function aboutAct(name: string, page: string, about: string): string {
  const lower = `${about}\n${page}`.toLowerCase();
  const words = name.toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? [];
  if (words.length === 0 || !words.every((w) => lower.includes(w))) return "";
  const lines = [about, ...page.split(/\n|(?<=[.!?]) /)].map((s) => tidy(s)).filter((s) => s.length < 400 && genresIn(s).length > 0);
  return [...new Set(lines)].slice(0, 4).join(" | ").slice(0, 700);
}

const DESCRIBES_PLACE = /\b(?:club|venue|bar|lounge|room|stage|space|home (?:of|to|for)|dedicated to)\b/i;

/** How a venue describes its music, such as "Brooklyn's home for heavy metal". */
export function venueWords(page: string, about = ""): string {
  const lines = page
    .split(/\n|(?<=[.!?]) /)
    .map((s) => s.trim())
    .filter((s) => s.length > 20 && s.length < 250 && !/\d{1,2}:\d{2}|\d ?[ap]m\b|https?:/i.test(s))
    .filter((s) => DESCRIBES_PLACE.test(s) && genresIn(s).length > 0)
    .slice(0, 3);
  // A page's description of itself is about the place, however it is put.
  return [...(genresIn(about).length > 0 ? [about] : []), ...lines].join(" ");
}

type SavedPerformer = { name?: string; kind: string; description: string | null; evidence?: string | null };

/** Sources write genres into a performer's evidence as "MusicBrainz; genres: metal, rock" (performers.ts). */
export function actsFrom(performers: (SavedPerformer | null)[]): Act[] {
  return performers.flatMap((p) => {
    if (p?.kind !== "musician" || !p.name || !isNamedAct(p.name)) return [];
    const filed = p.evidence?.match(/; genres: (.+)$/)?.[1].split(", ") ?? [];
    const genres = filed.flatMap((f) => GENRES.find((g) => g === f) ?? []);
    const note = [p.description, genres.length > 0 ? `genres: ${genres.join(", ").replace(/_/g, " ")}` : null].filter(Boolean).join("; ");
    // A name alone can be another act's, so it would only invite a guess.
    return note ? [{ name: p.name, note, genres }] : [];
  });
}

/** Karaoke, also as "ka-RAY-oke" at Ray's. */
const isKaraoke = (name: string) => /karay?oke/.test(name.toLowerCase().replace(/[^a-z]/g, ""));

/** People sing what they like at karaoke, so only a name such as "Punk Rock Karaoke" gives it a genre. */
function karaokeGenre(name: string): Genre | null {
  const named = genresIn(name);
  return named.length === 1 ? named[0] : null;
}

const JOB = /\bsinger[- ]songwriters?\b/gi;

/**
 * What a source says an act plays. "Singer-songwriter" in its description is a job: Dylan Brady of
 * 100 gecs, "American music producer and singer-songwriter", was called country because of it.
 */
const playedBy = (a: Act): Genre[] => (a.genres.length > 0 ? a.genres : genresIn(a.note.replace(JOB, " ")));

/** Whether "folk and country" can only come from an act's job, because no source says that anyone here plays it. */
const onlyAJob = (genre: string, acts: Act[]) =>
  genre === "folk_country" && acts.some((a) => a.note.search(JOB) >= 0) && !acts.some((a) => playedBy(a).includes("folk_country"));

/** Whether a genre saved earlier can stay: not one that karaoke took from its venue, or that came from an act's job. */
export function stands(show: Pick<Listing, "event_name">, genres: string[], acts: Act[]): boolean {
  if (genres.length === 0) return true;
  if (isKaraoke(show.event_name)) return genres.join() === karaokeGenre(show.event_name);
  return !genres.some((g) => onlyAJob(g, acts));
}

// ── Asking ─────────────────────────────────────────────────────────────────────

export const genrePrompt = `You decide what genre of music each event is for a New York City concert website. For each numbered listing, give the ONE genre that is most likely, and the words that show it.

Genres:
- jazz: also swing, big band, bebop.
- rock: also indie, alternative, punk, garage, grunge, shoegaze, emo, psychedelic, classic rock covers.
- metal: also hardcore and hardcore punk (never rock), metalcore, d-beat, grindcore, thrash, doom, sludge, crust, black and death metal.
- pop: also synth-pop, K-pop, pop hits, singalongs.
- electronic: also house, techno, trance, disco, drum and bass, ambient, experimental electronic, raves.
- hip_hop, rnb_soul (also funk, gospel), blues, folk_country (also singer-songwriter, bluegrass, Irish), latin, classical, global (also reggae, afrobeats, klezmer, Balkan).
- unclear: nothing shows the genre.

clue: what the genre rests on, the strongest one that applies:
- "listing": words in the listing, on its page, or on the act's own website, that describe the music. Copy up to 10 of them into words, exactly.
- "known_act": what you are told about an act under "known acts", or what you know for certain about an act that is listed there. Put the act's name in words. An act that isn't under "known acts" is never a clue, even when you think you know it.
- "venue": only how the venue describes its own music, when the listing itself gives no sign of another genre. Copy those words.
- "none": use it with "unclear".

Rules:
- Judge each event by itself. A venue can have a jazz night one day and a metal show the next.
- Words in the listing that name a genre, such as "big band", count for more than what is known about one act, who may only share a name.
- When there are several genres, choose the one that most of the music belongs to, or that the headliner plays.
- Known acts are listed in the order they are billed, and are matched by name only, so some are namesakes. When they play different genres, go with the first one. A famous act low on a bill of small unknown bands is most likely a namesake: use "unclear" if nothing else shows the genre.
- A band's name is not a clue: "Baby Killer" or "Blue Spruce" says nothing about its music. A party's name can be: "The Eurodance Party" is electronic, "Emo Nite" is rock.
- "Trio", "band", "DJ", "live music", "open mic" or "dance party" alone don't show a genre.
- Words such as "rock" or "pop" in a sentence about something else ("rock the night", "pop-up") are not clues.
- An act's description that only says "American musician" doesn't show a genre, but you may use what you know for certain about that act.
- "Singer-songwriter" in what is said about a known act is a job, not a genre.
- Prefer "unclear" over a guess.
Return every listing once, with its number.`;

const CLUES = ["listing", "known_act", "venue", "none"] as const;

const genreTool = {
  type: "function" as const,
  function: {
    name: "report_genres",
    description: "Report the most likely genre of each listing",
    parameters: {
      type: "object",
      required: ["listings"],
      properties: {
        listings: {
          type: "array",
          items: {
            type: "object",
            required: ["number", "clue", "words", "genre"],
            properties: {
              number: { type: "integer" },
              clue: { type: "string", enum: [...CLUES] },
              words: { type: ["string", "null"] },
              genre: { type: "string", enum: [...GENRES, "unclear"] },
            },
          },
        },
      },
    },
  },
};

/** The listing's own words, which a "listing" clue has to be copied from. */
const ownWords = (l: Listing) =>
  [l.event_name, l.artist_name, l.genre_words, l.description?.slice(0, 500), l.onCalendar, l.onOwnPage, l.onActsSite].filter(Boolean).join(" | ");

/** Acts in the order the event's name bills them. */
const billed = (l: Listing): Act[] => {
  const place = (a: Act) => quotable(`${l.event_name} | ${l.artist_name ?? ""}`).indexOf(quotable(a.name)) + 1 || 10_000;
  return [...(l.acts ?? [])].sort((a, b) => place(a) - place(b));
};

function describe(l: Listing, i: number): string {
  return [
    `${i + 1}. ${l.event_name}`,
    l.artist_name && l.artist_name !== l.event_name ? `performer: ${l.artist_name}` : "",
    l.event_type === "live_band" ? "" : `type: ${l.event_type.replace("_", " ")}`,
    l.genre_words ? `kind of music, from the page: ${l.genre_words}` : "",
    l.description ? `description: ${tidy(l.description).slice(0, 500)}` : "",
    l.onCalendar ? `on the calendar: ${l.onCalendar}` : "",
    l.onOwnPage ? `on its own page: ${l.onOwnPage}` : "",
    l.onActsSite ? `on the act's own website: ${l.onActsSite}` : "",
    l.acts?.length ? `known acts: ${billed(l).slice(0, 5).map((a) => `${a.name} (${a.note})`).join("; ")}` : "",
  ]
    .filter(Boolean)
    .join("\n   ");
}

// Words that turn up in every kind of listing.
const SAYS_NOTHING =
  /\b(?:the|a|an|and|with|w|of|in|at|to|for|by|presents?|live|music|musicians?|band|bands|trio|quartet|quintet|sextet|duo|ensemble|orchestra|dj|djs|party|dance|dancing|night|nights|nite|open|mic|jam|session|set|sets|show|shows|concert|tour|album|release|special|guests?|friends|new|year|years|eve|american|musician|singer|artist|acts?)\b/g;

/** "The Theo Hill Trio" is how jazz groups are billed. At a place with other kinds of music it can be anything. */
const JAZZ_GROUP = /(?<!\bstring )\b(?:trio|quartet|quintet|sextet|septet|octet|nonet)\b/i;

/** Whether the words the model points to are there, and say more than the name of an act. */
export function holds(l: Listing, clue: string, words: string | null, venue: string): boolean {
  const said = quotable(words ?? "").replace(/^["'.… ]+|["'.… ]+$/g, "");
  if (!said) return false;
  if (clue === "known_act") return (l.acts ?? []).some((a) => said.includes(quotable(a.name)) || quotable(a.name).includes(said));
  if (clue === "venue") return quotable(venue).includes(said);
  if (clue !== "listing") return false;
  const own = quotable(ownWords(l));
  // Words that name a genre may be picked from different places, as in "psychedelic, cumbia".
  if (genresIn(said).length > 0) return said.split(/[^\p{L}\d&-]+/u).every((word) => own.includes(word));
  if (!own.includes(said)) return false;
  const names = [l.artist_name, ...(l.acts ?? []).map((a) => a.name)].filter((n): n is string => !!n).map(quotable);
  // A name without a genre in it says nothing: "I Love Rockstars" isn't a night of rock.
  if (quotable(l.event_name).includes(said)) return false;
  const rest = names.reduce((s, n) => s.split(n).join(" "), said).replace(SAYS_NOTHING, " ");
  return /[a-z]{3}/.test(rest);
}

const listingKey = (l: Pick<Listing, "event_name" | "artist_name">) => `${l.event_name}|${l.artist_name ?? ""}`;

/** The clue is kept for dry runs and logs. */
export type Judgment = { genre: Genre | null; clue: string; words: string | null };

/**
 * The most likely genre of each listing, by listingKey. Null means that nothing shows it. A listing
 * the model skipped is left out. Throws when the model can't be asked.
 */
export async function judgeGenres(openai: OpenAI, venueName: string, listings: Listing[], venue = ""): Promise<Map<string, Judgment>> {
  const all = [...new Map(listings.map((l) => [listingKey(l), l])).values()];
  const answers = new Map<string, Judgment>();
  for (const l of all) if (isKaraoke(l.event_name)) answers.set(listingKey(l), { genre: karaokeGenre(l.event_name), clue: "karaoke", words: null });
  const unique = all.filter((l) => !isKaraoke(l.event_name));
  const askChunk = async (chunk: Listing[]) => {
    const completion = await openai.chat.completions.create(
      {
        model: MODEL,
        temperature: 0,
        messages: [
          { role: "system", content: genrePrompt },
          {
            role: "user",
            content: `Venue: ${venueName}${venue ? `\nThe venue about its music: ${venue}` : ""}\n\n${chunk.map(describe).join("\n")}`,
          },
        ],
        tools: [genreTool],
        tool_choice: { type: "function", function: { name: "report_genres" } },
      },
      { timeout: 30_000, maxRetries: 1 },
    );
    const call = completion.choices[0]?.message?.tool_calls?.[0];
    let said: unknown = null;
    try {
      if (call?.type === "function") said = (JSON.parse(call.function.arguments) as { listings?: unknown }).listings;
    } catch {
      // Cut off or malformed: these stay unjudged.
    }
    for (const row of Array.isArray(said) ? (said as Record<string, unknown>[]) : []) {
      const listing = chunk[Number(row?.number) - 1];
      if (!listing) continue;
      const genre = GENRES.find((g) => g === row.genre) ?? null;
      const words = typeof row.words === "string" && row.words !== "null" ? row.words : null;
      const clue = String(row.clue);
      const sure = genre !== null && holds(listing, clue, words, `${venueName} | ${venue}`);
      if (sure && clue === "known_act") {
        // The headliner decides. A smaller act that plays something else is often a namesake.
        const [headliner] = billed(listing);
        const plays = quotable(listing.event_name).startsWith(quotable(headliner.name)) ? playedBy(headliner) : [];
        if (plays.length > 0) {
          answers.set(listingKey(listing), { genre: plays.includes(genre) ? genre : plays[0], clue, words: headliner.name });
          continue;
        }
        if (onlyAJob(genre, listing.acts ?? [])) {
          answers.set(listingKey(listing), { genre: null, clue: "only an act's job", words });
          continue;
        }
      }
      answers.set(listingKey(listing), { genre: sure ? genre : null, clue: genre && !sure ? `${clue}, not backed up (${genre})` : clue, words });
    }
  };
  const ask = async (list: Listing[]) => {
    for (let i = 0; i < list.length; i += CHUNK * 3) {
      await Promise.all([0, 1, 2].map((n) => list.slice(i + n * CHUNK, i + (n + 1) * CHUNK)).filter((c) => c.length > 0).map(askChunk));
    }
  };
  await ask(unique);
  if (unique.length > 0 && !unique.some((l) => answers.has(listingKey(l)))) throw new Error("The genre model gave no answer");
  const skipped = unique.filter((l) => !answers.has(listingKey(l)));
  if (skipped.length > 0) await ask(skipped);

  const settled = [...answers.values()].flatMap((a) => a.genre ?? []);
  const jazz = settled.filter((g) => g === "jazz").length;
  const booksJazz = jazz >= 2 && jazz >= settled.length / 2;
  for (const l of unique) {
    const answer = answers.get(listingKey(l));
    if (!answer || answer.genre) continue;
    // A genre in the listing's own name or in the page's word for it needs no model.
    const named = genresIn(l.event_name, l.artist_name, l.genre_words);
    // Then what a source files the act under that is named first.
    const act = billed(l).find((a) => a.genres.length > 0);
    // Then the few rooms that book one kind of music all year, such as the Village Vanguard.
    const house = l.event_type === "live_band" || l.event_type === "jam_session" ? fallbackGenres(venueName) : [];
    if (named.length === 1) Object.assign(answer, { genre: named[0], clue: "its name" });
    else if (act) Object.assign(answer, { genre: act.genres[0], clue: "a source on who plays", words: act.name });
    else if (named.length === 0 && booksJazz && l.event_type === "live_band" && JAZZ_GROUP.test(l.event_name)) {
      Object.assign(answer, { genre: "jazz", clue: "billed like a jazz group, where jazz is common" });
    } else if (named.length === 0 && house.length === 1) Object.assign(answer, { genre: house[0], clue: "what this venue always books" });
  }
  return answers;
}

/** The answer for one show, as saved: one genre, or an empty list when it isn't known. */
export function genreFor(show: Pick<Listing, "event_name" | "artist_name">, answers: Map<string, Judgment>): Genre[] | undefined {
  const answer = answers.get(listingKey(show));
  return answer && (answer.genre ? [answer.genre] : []);
}

// ── What was judged before ─────────────────────────────────────────────────────

/**
 * Who judged a venue's shows. A scrape has read the venue's pages. The catch-up knows only what is saved,
 * so its genres stand in until a scrape has looked.
 */
const BY_SCRAPE = "genres-scrape";
const BY_CATCH_UP = "genres";

/** Notes that this venue's shows were all judged, as of the time its scrape was saved. */
export async function recordGenres(supabase: SupabaseClient, venueId: string, at: string, by = BY_SCRAPE) {
  const { error } = await supabase.from("scrape_logs").insert({ venue_id: venueId, workflow: by, status: "success", created_at: at });
  if (error) console.warn(`[genres] log failed for ${venueId}: ${error.message}`);
}

/** Whether a scrape settled the genres saved for this venue, and not the catch-up or the older rules. */
export async function wasJudged(supabase: SupabaseClient, venueId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("scrape_logs")
    .select("created_at")
    .eq("venue_id", venueId)
    .eq("workflow", BY_SCRAPE)
    .gte("created_at", GENRES_SINCE)
    .limit(1);
  return !error && (data ?? []).length > 0;
}

const actsOf = (s: Pick<SavedShow, "event_performers">) => actsFrom(s.event_performers.map((p) => p.performers));

type SavedShow = {
  id: string;
  venue_id: string;
  event_name: string;
  artist_name: string | null;
  event_type: string;
  description: string | null;
  genres: string[] | null;
  performers_checked_at: string | null;
  event_performers: { performers: SavedPerformer | null }[];
};

const CHECK_SAVED_MS = 3 * 86_400_000;

/** Shows without a genre and, until every venue was scraped again, those whose genre stands() may refuse. */
const mayNeedALook = () =>
  ["genres.is.null", "genres.eq.{}", ...(Date.now() < Date.parse(STANDS_SINCE) + CHECK_SAVED_MS ? ["event_name.ilike.%oke%", "genres.cs.{folk_country}"] : [])].join(",");

type BlankShow = Pick<SavedShow, "id" | "venue_id" | "event_name" | "event_type" | "genres" | "performers_checked_at" | "event_performers">;

/**
 * Judges the coming shows that no scrape has judged: those saved before this step existed, those of a
 * scrape where the model didn't answer, and those without a genre when more is known about who plays.
 * Reads only our own database, not the venue. A dry run reports and saves nothing.
 */
export async function genreBacklog(
  supabase: SupabaseClient,
  openai: OpenAI,
  today: string,
  { budgetMs = 240_000, concurrency = 5, dryRun = false, venue: only = "" } = {},
) {
  const began = Date.now();
  const [blank, venues, logs] = await Promise.all([
    // Only what tells whether a judged venue needs another look.
    fetchAll<BlankShow>((from, to) =>
      supabase
        .from("show_details")
        .select("id, venue_id, event_name, event_type, genres, performers_checked_at, event_performers(performers(name, kind, description, evidence))")
        .gte("date", today)
        .is("hidden_reason", null)
        .or(mayNeedALook())
        .order("id")
        .range(from, to)
        .returns<BlankShow[]>(),
    ),
    fetchAll<{ id: string; name: string; extracted_at: string | null }>((from, to) =>
      supabase.from("venues").select("id, name, extracted_at").order("id").range(from, to),
    ),
    fetchAll<{ venue_id: string | null; created_at: string }>((from, to) =>
      supabase
        .from("scrape_logs")
        .select("venue_id, created_at")
        .in("workflow", [BY_SCRAPE, BY_CATCH_UP])
        .gte("created_at", GENRES_SINCE)
        .order("created_at")
        .order("id")
        .range(from, to),
    ),
  ]);
  const judgedAt = new Map(logs.map((l) => [l.venue_id, Date.parse(l.created_at)]));
  /** Whether a show of a venue judged before needs another look. */
  const asksAgain = (v: { id: string; extracted_at: string | null }, s: BlankShow) => {
    const last = judgedAt.get(v.id)!;
    const rescraped = v.extracted_at !== null && Date.parse(v.extracted_at) > last;
    if (s.genres?.length) {
      // The venue's page may have shown the genre, and only a scrape can look there. Here a source has to say otherwise.
      const settled = isKaraoke(s.event_name) || actsOf(s).some((a) => a.genres.length > 0);
      return settled && last < Date.parse(STANDS_SINCE) && !stands(s, s.genres, actsOf(s));
    }
    if (isKaraoke(s.event_name)) return karaokeGenre(s.event_name) !== null;
    // A source's genre always settles a show, so asking again because of one happens once.
    return rescraped || Date.parse(s.performers_checked_at ?? "") > last || actsOf(s).some((a) => a.genres.length > 0);
  };
  const blankOf = new Map<string, BlankShow[]>();
  for (const s of blank) blankOf.set(s.venue_id, [...(blankOf.get(s.venue_id) ?? []), s]);
  const maybeDue = venues
    .filter((v) => !only || v.name.toLowerCase().includes(only.toLowerCase()))
    .filter((v) => !judgedAt.has(v.id) || blankOf.get(v.id)?.some((s) => asksAgain(v, s)));
  const shows = await fetchOfVenues<SavedShow>(maybeDue.map((v) => v.id), (ids, from, to) =>
    supabase
      .from("show_details")
      .select(
        "id, venue_id, event_name, artist_name, event_type, description, genres, performers_checked_at, event_performers(performers(name, kind, description, evidence))",
      )
      .in("venue_id", ids)
      .gte("date", today)
      .is("hidden_reason", null)
      .order("id")
      .range(from, to)
      .returns<SavedShow[]>(),
  );
  const byVenue = new Map<string, SavedShow[]>();
  for (const show of shows) {
    // Jams checked by hand have a genre from the same check.
    if (jamNames(show.venue_id).includes(show.event_name)) continue;
    byVenue.set(show.venue_id, [...(byVenue.get(show.venue_id) ?? []), show]);
  }
  const toJudge = (v: { id: string; extracted_at: string | null }): SavedShow[] => {
    const rows = byVenue.get(v.id) ?? [];
    return judgedAt.has(v.id) ? rows.filter((s) => asksAgain(v, s)) : rows;
  };
  const due = maybeDue
    .map((v) => ({ ...v, rows: toJudge(v) }))
    .filter((v) => v.rows.length > 0);

  const summary = { due: due.length, judged: 0, failed: 0, shows: 0, counts: {} as Record<string, number>, lines: [] as string[] };
  const queue = [...due];
  const worker = async () => {
    while (queue.length > 0 && Date.now() - began < budgetMs) {
      const { id, name, rows } = queue.shift()!;
      try {
        const answers = await judgeGenres(
          openai,
          name,
          rows.map((r) => ({ ...r, acts: actsOf(r) })),
        );
        const changes = new Map<string, string[]>();
        for (const row of rows) {
          const genres = genreFor(row, answers);
          if (!genres) continue;
          summary.shows++;
          summary.counts[genres[0] ?? "none"] = (summary.counts[genres[0] ?? "none"] ?? 0) + 1;
          if (row.genres?.join() !== genres.join()) changes.set(genres.join(), [...(changes.get(genres.join()) ?? []), row.id]);
        }
        if (dryRun) {
          for (const [key, a] of answers) summary.lines.push(`${name}: ${key} => ${a.genre ?? "-"} [${a.clue}: ${a.words ?? ""}]`);
        } else {
          for (const [genre, ids] of changes) await setGenres(supabase, ids, genre ? [genre] : []);
          await recordGenres(supabase, id, new Date(began).toISOString(), BY_CATCH_UP);
        }
        summary.judged++;
      } catch (err) {
        summary.failed++;
        console.warn(`[genres] ${name}: ${(err as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return summary;
}
