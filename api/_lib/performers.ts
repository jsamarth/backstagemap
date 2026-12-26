/**
 * Performer job: finds who plays each upcoming show, looks them up on Wikidata,
 * MusicBrainz and (when keys are set) Spotify, stores their links, and hides a show
 * only when there is clear evidence it isn't music.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import OpenAI from "openai";
import { nycToday } from "./scrapeRules.js";
import {
  combine,
  exactMusicBrainz,
  exactSpotify,
  hideDecision,
  isNameInText,
  isUsableName,
  linksFromMusicBrainz,
  nameKey,
  pickMusicBrainz,
  pickSpotify,
  pickWikidata,
  readMusicBrainz,
  readWikidata,
  withoutWrongMatches,
  WRONG_MATCHES,
  type MbArtist,
  type MbCandidate,
  type MbRelation,
  type PerformerKind,
  type PerformerLinks,
  type PerformerResult,
  type SpArtist,
  type SpCandidate,
  type WdEntity,
} from "./performerRules.js";
import { serviceClient } from "./supabase.js";

const MODEL = "gpt-4o-mini";
// Wikidata and MusicBrainz both ask for a descriptive user agent with a contact URL.
const UA = "BackstageMap/1.0 (https://www.backstagemap.com)";
const FETCH_TIMEOUT_MS = 15_000;
const MAX_PERFORMERS_PER_EVENT = 6;
const EXTRACT_BATCH = 20;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The source refused the call because we made too many. */
class TooManyRequestsError extends Error {
  constructor(
    message: string,
    readonly retryAfterSeconds: number,
  ) {
    super(message);
  }
}

async function getJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      headers: { "User-Agent": UA, Accept: "application/json", ...(init.headers ?? {}) },
      signal: controller.signal,
    });
    if (res.status === 429) {
      const body = (await res.json().catch(() => null)) as { error?: { reason?: string } } | null;
      const wait = Number(res.headers.get("retry-after")) || 3600;
      throw new TooManyRequestsError(`${new URL(url).hostname} 429 ${body?.error?.reason ?? "rate limit"}, retry after ${wait}s`, wait);
    }
    if (!res.ok) throw new Error(`${new URL(url).hostname} ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Wikidata ----------

async function wikidataEntities(ids: string[]): Promise<WdEntity[]> {
  if (ids.length === 0) return [];
  const url =
    "https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&languages=en&sitefilter=enwiki" +
    `&props=labels|aliases|descriptions|claims|sitelinks&ids=${ids.map(encodeURIComponent).join("|")}`;
  const data = await getJson<{ entities?: Record<string, WdEntity> }>(url);
  return Object.values(data.entities ?? {}).filter((e) => e && e.id);
}

async function searchWikidata(name: string): Promise<WdEntity[]> {
  const url =
    "https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&uselang=en&type=item&limit=7" +
    `&search=${encodeURIComponent(name)}`;
  const data = await getJson<{ search?: { id: string }[] }>(url);
  const ids = (data.search ?? []).map((s) => s.id).slice(0, 7);
  return wikidataEntities(ids);
}

// ---------- MusicBrainz (1 request per second) ----------

let mbNextSlot = 0;
async function mbGet<T>(url: string): Promise<T> {
  // MusicBrainz answers 503 when an IP goes over its rate, and Vercel's IPs are shared,
  // so wait our turn and retry a couple of times with a longer gap.
  for (let attempt = 0; ; attempt++) {
    const slot = Math.max(Date.now(), mbNextSlot);
    mbNextSlot = slot + 1100 + attempt * 1500;
    await sleep(slot - Date.now());
    try {
      return await getJson<T>(url);
    } catch (err) {
      const msg = (err as Error).message;
      if (attempt >= 2 || !/ 503$| 502$|fetch failed|aborted/.test(msg)) throw err;
    }
  }
}

async function searchMusicBrainz(name: string): Promise<MbArtist[]> {
  const q = encodeURIComponent(`artist:"${name.replace(/"/g, "")}"`);
  const data = await mbGet<{ artists?: MbArtist[] }>(`https://musicbrainz.org/ws/2/artist/?query=${q}&fmt=json&limit=10`);
  return data.artists ?? [];
}

async function musicBrainzById(id: string): Promise<{ artist: MbArtist; relations: MbRelation[] }> {
  const data = await mbGet<MbArtist & { relations?: MbRelation[] }>(
    `https://musicbrainz.org/ws/2/artist/${encodeURIComponent(id)}?inc=url-rels+tags&fmt=json`,
  );
  return { artist: data, relations: data.relations ?? [] };
}

// ---------- Spotify (only when keys are set) ----------

export function spotifyEnabled(): boolean {
  return !!(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET);
}

/**
 * Spotify counts searches against a quota it doesn't publish. Once it is spent, every search is
 * refused until the time Spotify names, so none are sent before then. Performers looked up in the
 * meantime keep spotify_checked_at empty, and recheckMatches searches them later.
 */
let spotifyPausedUntil = 0;
const SPOTIFY_PAUSE = "spotify_pause"; // The workflow name of a pause in scrape_logs, where all runs see it.
const SHORT_WAIT_SECONDS = 5;

function spotifyAvailable(): boolean {
  return spotifyEnabled() && Date.now() >= spotifyPausedUntil;
}

async function loadSpotifyPause(supabase: SupabaseClient): Promise<void> {
  const { data, error } = await supabase
    .from("scrape_logs")
    .select("error")
    .eq("workflow", SPOTIFY_PAUSE)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) console.warn(`[performers] reading the Spotify pause failed: ${error.message}`);
  const until = Date.parse(data?.[0]?.error ?? "");
  if (until > spotifyPausedUntil) spotifyPausedUntil = until;
}

/** Looks a performer up, and tells later runs if Spotify asked for a pause. */
async function lookupAndNotePause(supabase: SupabaseClient, name: string): Promise<Lookup> {
  const before = spotifyPausedUntil;
  const result = await lookupPerformer(name);
  if (spotifyPausedUntil > before) {
    const until = new Date(spotifyPausedUntil).toISOString();
    console.warn(`[performers] Spotify searches paused until ${until}`);
    const { error } = await supabase.from("scrape_logs").insert({ workflow: SPOTIFY_PAUSE, status: "failure", error: until });
    if (error) console.warn(`[performers] saving the Spotify pause failed: ${error.message}`);
  }
  return result;
}

let spotifyToken: { value: string; expires: number } | null = null;
async function spotifyAccessToken(): Promise<string> {
  if (spotifyToken && spotifyToken.expires > Date.now() + 30_000) return spotifyToken.value;
  const basic = Buffer.from(`${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`).toString("base64");
  const data = await getJson<{ access_token: string; expires_in: number }>("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  spotifyToken = { value: data.access_token, expires: Date.now() + data.expires_in * 1000 };
  return data.access_token;
}

async function searchSpotify(name: string, retry = true): Promise<SpArtist[]> {
  try {
    return await requestSpotifySearch(name);
  } catch (err) {
    if (!(err instanceof TooManyRequestsError)) throw err;
    if (retry && err.retryAfterSeconds <= SHORT_WAIT_SECONDS) {
      await sleep(err.retryAfterSeconds * 1000);
      return searchSpotify(name, false);
    }
    spotifyPausedUntil = Date.now() + err.retryAfterSeconds * 1000;
    throw err;
  }
}

async function requestSpotifySearch(name: string): Promise<SpArtist[]> {
  const token = await spotifyAccessToken();
  // The Personal tier caps search at 10 results.
  const data = await getJson<{ artists?: { items?: SpArtist[] } }>(
    `https://api.spotify.com/v1/search?type=artist&limit=10&q=${encodeURIComponent(name)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return data.artists?.items ?? [];
}

// ---------- One performer ----------

export interface Lookup extends PerformerResult {
  name: string;
  errors: string[];
  /** Spotify gave an answer. False when the call failed, searches are paused or no keys are set. */
  spotifyChecked: boolean;
  /** Neither MusicBrainz nor Spotify answered, so this says little about who the act is. */
  inconclusive: boolean;
}

/** Look one name up everywhere. Source failures are recorded, not thrown. */
export async function lookupPerformer(name: string): Promise<Lookup> {
  const errors: string[] = [];
  const attempt = async <T>(label: string, fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (err) {
      errors.push(`${label}: ${(err as Error).message}`);
      return null;
    }
  };

  const [wdItems, spArtists] = await Promise.all([
    attempt("wikidata", async () => withoutWrongMatches(await searchWikidata(name))),
    spotifyAvailable() ? attempt("spotify", async () => withoutWrongMatches(await searchSpotify(name))) : null,
  ]);
  const mbArtists = await attempt("musicbrainz search", async () => withoutWrongMatches(await searchMusicBrainz(name)));

  // Several acts with this name, in any source: a match then needs more than the name.
  const shared = exactMusicBrainz(name, mbArtists ?? []).length > 1 || exactSpotify(name, spArtists ?? []).length > 1;
  // With neither source to say whether the name is shared, a match can't be trusted.
  const sharedUnknown = !mbArtists && !spArtists;

  let wd = pickWikidata(name, wdItems ?? [], shared || sharedUnknown);

  let mb: MbCandidate | null = null;
  let mbLinks: (PerformerLinks & { wikidataId: string | null }) | null = null;
  const mbId = wd?.music ? null : (pickMusicBrainz(name, mbArtists ?? [], shared)?.id ?? null);
  if (mbId) {
    const full = await attempt("musicbrainz", () => musicBrainzById(mbId));
    if (full) {
      mb = readMusicBrainz(full.artist);
      mbLinks = linksFromMusicBrainz(full.relations);
    }
  }

  // MusicBrainz knew the Wikidata item but the name search didn't settle on it.
  if (!wd && mbLinks?.wikidataId) {
    const [entity] = (await attempt("wikidata by id", () => wikidataEntities([mbLinks!.wikidataId!]))) ?? [];
    if (entity) wd = readWikidata(entity);
  }

  const knownSpotify = wd?.links.spotify_url ?? mbLinks?.spotify_url ?? null;
  const sp = knownSpotify || shared ? null : pickSpotify(name, spArtists ?? []);

  return {
    name,
    errors,
    spotifyChecked: spArtists !== null,
    inconclusive: sharedUnknown,
    ...combine({ wd, mb, mbLinks, sp }),
  };
}

// ---------- Finding performer names ----------

export interface EventRow {
  id: string;
  event_name: string;
  artist_name: string | null;
  description: string | null;
}

export interface Extracted {
  performers: string[];
  category: string;
  reason: string | null;
}

const EXTRACT_PROMPT = `You read NYC event listings and pick out who performs.

For each event, return:
- performers: the names of the musicians, bands, DJs or other acts performing, copied exactly as written in the listing. Leave out instruments and roles ("Cello", "Vocals and Guitar"), series and party names ("Family Bowl", "Open Mic", "Candlelight Concert"), venue names, presenters ("Elsewhere Presents" means only the act after it counts), and placeholders like "special guests", "TBA" or "and friends". An artist being covered or paid tribute to is not a performer: "Candlelight: Tribute to Bad Bunny" and "Music of David Bowie for Kids" have no named performer, and "Zoso The Ultimate Led Zeppelin Experience" is performed by "Zoso". List each act separately: "Gent Treadly featuring Stanley Jordan" is two performers, "Gent Treadly" and "Stanley Jordan". Never add a name that isn't in the listing. Use [] when no act is named.
- category: what kind of event it is.
  - "music": any concert, DJ set, open mic, jam session, music festival, tribute or cover show, kids' music show, dance party, New Year's Eve party or other event with music. Use this whenever music is part of the event, and when the listing describes a music event without naming the performer.
  - "comedy": stand-up, improv or a comedian's tour. Use what you know about well-known performers: a famous stand-up comedian's show is comedy.
  - "talk": a lecture, panel, reading or podcast taping.
  - "film": a film or TV screening.
  - "theater": a play or other stage show that isn't a concert.
  - "trivia": trivia, bingo or a quiz night.
  - "unsure": anything else, or when you can't tell. If the listing is only a name you don't recognize, choose "unsure".
- category_reason: a few words explaining the category when it isn't "music", otherwise null.`;

const KNOWN_CATEGORIES = new Set(["music", "comedy", "talk", "film", "theater", "trivia", "unsure"]);

const extractTool: OpenAI.Chat.Completions.ChatCompletionTool = {
  type: "function",
  function: {
    name: "record_performers",
    description: "Record the performers and category of each event",
    parameters: {
      type: "object",
      properties: {
        events: {
          type: "array",
          items: {
            type: "object",
            properties: {
              i: { type: "integer" },
              performers: { type: "array", items: { type: "string" } },
              category: { type: "string", enum: ["music", "comedy", "talk", "film", "theater", "trivia", "unsure"] },
              category_reason: { type: ["string", "null"] },
            },
            required: ["i", "performers", "category", "category_reason"],
          },
        },
      },
      required: ["events"],
    },
  },
};

export function eventText(e: EventRow): string {
  return [e.event_name, e.artist_name, e.description?.slice(0, 400)].filter(Boolean).join(" | ");
}

export async function extractPerformers(events: EventRow[]): Promise<Map<string, Extracted>> {
  const out = new Map<string, Extracted>();
  if (events.length === 0) return out;
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set");
  const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

  for (let start = 0; start < events.length; start += EXTRACT_BATCH) {
    const batch = events.slice(start, start + EXTRACT_BATCH);
    const listing = batch.map((e, i) => `${i}. ${eventText(e)}`).join("\n");
    const completion = await openai.chat.completions.create({
      model: MODEL,
      temperature: 0,
      messages: [
        { role: "system", content: EXTRACT_PROMPT },
        { role: "user", content: listing },
      ],
      tools: [extractTool],
      tool_choice: { type: "function", function: { name: "record_performers" } },
    });
    const call = completion.choices[0]?.message?.tool_calls?.[0];
    if (!call || call.type !== "function") continue;
    let parsed: { events?: { i: number; performers?: string[]; category?: string; category_reason?: string | null }[] };
    try {
      parsed = JSON.parse(call.function.arguments);
    } catch {
      continue;
    }
    for (const item of parsed.events ?? []) {
      const e = batch[item.i];
      if (!e) continue;
      const text = eventText(e);
      const seen = new Set<string>();
      const performers = (item.performers ?? [])
        .map((p) => String(p).trim())
        .filter((p) => isUsableName(p) && isNameInText(p, text))
        .filter((p) => !seen.has(nameKey(p)) && !!seen.add(nameKey(p)))
        .slice(0, MAX_PERFORMERS_PER_EVENT);
      const category = KNOWN_CATEGORIES.has(String(item.category)) ? String(item.category) : "unsure";
      out.set(e.id, { performers, category, reason: category === "music" ? null : (item.category_reason ?? null) });
    }
  }
  return out;
}

// ---------- The batch ----------

interface PerformerRow {
  id: string;
  name: string;
  name_key: string;
  kind: PerformerKind;
  evidence: string | null;
  checked_at: string | null;
}

function performerUpdate(l: Lookup, now: string) {
  return {
    kind: l.kind,
    description: l.description,
    evidence: l.evidence,
    spotify_url: l.spotify_url,
    wikipedia_url: l.wikipedia_url,
    bandcamp_url: l.bandcamp_url,
    youtube_url: l.youtube_url,
    apple_music_url: l.apple_music_url,
    soundcloud_url: l.soundcloud_url,
    website_url: l.website_url,
    musicbrainz_id: l.musicbrainz_id,
    wikidata_id: l.wikidata_id,
    spotify_id: l.spotify_id,
    checked_at: now,
    ...(l.spotifyChecked ? { spotify_checked_at: now } : {}),
  };
}

/** True once the performers migration has been applied. */
export async function performersReady(supabase: SupabaseClient): Promise<boolean> {
  const { error } = await supabase.from("performers").select("id").limit(1);
  return !error;
}

/** Matches made before this time used looser rules (one same-name act was enough), so they are looked up again. */
const MATCH_RULES_SINCE = "2026-12-25T20:30:00Z";

/**
 * Looks up again: musicians matched under the old rules, and performers whose Spotify search
 * failed. A match that no longer holds loses its links.
 */
async function recheckMatches(
  supabase: SupabaseClient,
  limit: number,
  now: string,
  deadline: number,
  { oldMatchesOnly = false } = {},
) {
  const out = { rechecked: 0, unlinked: 0 };
  if (limit <= 0) return out;
  let query = supabase
    .from("performers")
    .select("id, name, kind")
    .neq("kind", "not_musician")
    .not("checked_at", "is", null);
  const wrong = [...WRONG_MATCHES].join(",");
  const oldMatch = `and(kind.eq.musician,checked_at.lt."${MATCH_RULES_SINCE}"),wikidata_id.in.(${wrong}),spotify_id.in.(${wrong})`;
  const withSpotify = spotifyAvailable() && !oldMatchesOnly;
  query = withSpotify ? query.or(`${oldMatch},spotify_checked_at.is.null`) : query.or(oldMatch);
  const { data, error } = await query.order("checked_at", { ascending: true }).limit(limit);
  if (error) console.warn(`[performers] recheck query failed: ${error.message}`);
  let failures = 0;
  for (const p of data ?? []) {
    if (Date.now() > deadline || (withSpotify && !spotifyAvailable())) break;
    const l = await lookupAndNotePause(supabase, p.name);
    if (l.inconclusive || l.errors.some((e) => e.startsWith("wikidata"))) {
      console.warn(`[performers] recheck failed for ${p.name}: ${l.errors.join("; ")}`);
      // An outage: keep the row as it is and try again next run. One name that always fails
      // must not hold up the rest, so only stop after a few failures.
      if (++failures >= 3) break;
      continue;
    }
    await supabase.from("performers").update(performerUpdate(l, now)).eq("id", p.id);
    out.rechecked++;
    if (p.kind === "musician" && l.kind !== "musician") out.unlinked++;
  }
  return out;
}

export interface PerformerBatchSummary {
  skipped?: string;
  events: number;
  performersLookedUp: number;
  musicians: number;
  notMusicians: number;
  hidden: { event: string; reason: string }[];
  rechecked: number;
  /** Of those, how many turned out not to be a sure match. */
  unlinked: number;
  errors: number;
  seconds: number;
}

export async function runPerformerBatch(opts: { maxEvents: number; maxLookups: number; budgetMs: number }) {
  const started = Date.now();
  const now = new Date(started).toISOString();
  const recheckBefore = new Date(started - 7 * 86_400_000).toISOString();
  const supabase = serviceClient();
  const summary: PerformerBatchSummary = {
    events: 0,
    performersLookedUp: 0,
    musicians: 0,
    notMusicians: 0,
    hidden: [],
    rechecked: 0,
    unlinked: 0,
    errors: 0,
    seconds: 0,
  };

  if (!(await performersReady(supabase))) {
    return { ...summary, skipped: "performers tables missing: apply supabase/migrations/20261221000000_performers.sql" };
  }

  if (spotifyEnabled()) await loadSpotifyPause(supabase);

  // Links made by the old matching rules can point at the wrong artist, so they go before new shows.
  // They get most of the run, not all of it, so new shows still move along.
  const old = await recheckMatches(supabase, opts.maxLookups, now, started + opts.budgetMs * 0.7, { oldMatchesOnly: true });

  const { data: events, error } = await supabase
    .from("events")
    .select("id, event_name, artist_name, description")
    .gte("date", nycToday(new Date(started)))
    .is("performers_checked_at", null)
    .is("hidden_reason", null)
    .order("date", { ascending: true })
    .limit(opts.maxEvents);
  if (error) throw new Error(`events query failed: ${error.message}`);

  const extracted = await extractPerformers((events ?? []) as EventRow[]);

  // Load every performer these events mention in one query.
  const allNames = new Map<string, string>();
  for (const ex of extracted.values()) for (const n of ex.performers) if (!allNames.has(nameKey(n))) allNames.set(nameKey(n), n);
  const known = new Map<string, PerformerRow>();
  const keys = [...allNames.keys()];
  for (let i = 0; i < keys.length; i += 100) {
    const { data } = await supabase
      .from("performers")
      .select("id, name, name_key, kind, evidence, checked_at")
      .in("name_key", keys.slice(i, i + 100));
    for (const p of (data ?? []) as PerformerRow[]) known.set(p.name_key, p);
  }

  for (const e of (events ?? []) as EventRow[]) {
    if (Date.now() - started > opts.budgetMs) break;
    const ex = extracted.get(e.id);
    if (!ex) continue; // The model skipped it; it stays unchecked and is retried next run.

    // Make sure every performer has a row, and look up the new ones.
    const rows: PerformerRow[] = [];
    let outOfLookups = false;
    for (const name of ex.performers) {
      const key = nameKey(name);
      let row = known.get(key);
      if (!row) {
        const { data, error: insertError } = await supabase
          .from("performers")
          .upsert({ name, name_key: key }, { onConflict: "name_key" })
          .select("id, name, name_key, kind, evidence, checked_at")
          .single();
        if (insertError || !data) {
          summary.errors++;
          continue;
        }
        row = data as PerformerRow;
        known.set(key, row);
      }
      // New names, plus unknown ones checked over a week ago (a lookup may have failed,
      // or the act may have a page now).
      if (!row.checked_at || (row.kind === "unknown" && row.checked_at < recheckBefore)) {
        if (summary.performersLookedUp + old.rechecked >= opts.maxLookups) {
          outOfLookups = true;
          break;
        }
        const l = await lookupAndNotePause(supabase, row.name);
        summary.performersLookedUp++;
        if (l.errors.length) {
          summary.errors++;
          console.warn(`[performers] ${row.name}: ${l.errors.join("; ")}`);
        }
        await supabase.from("performers").update(performerUpdate(l, now)).eq("id", row.id);
        row = { ...row, kind: l.kind, evidence: l.evidence, checked_at: now };
        known.set(key, row);
      }
      if (row.kind === "musician") summary.musicians++;
      if (row.kind === "not_musician") summary.notMusicians++;
      rows.push(row);
    }
    if (outOfLookups) break; // Finish this event next run.

    if (rows.length > 0) {
      await supabase
        .from("event_performers")
        .upsert(rows.map((r, position) => ({ event_id: e.id, performer_id: r.id, position })), {
          onConflict: "event_id,performer_id",
        });
    }

    const hidden_reason = hideDecision({
      category: ex.category,
      modelReason: ex.reason,
      eventText: eventText(e),
      performers: rows.map((r) => ({ name: r.name, kind: r.kind, evidence: r.evidence })),
    });
    if (hidden_reason) summary.hidden.push({ event: e.event_name, reason: hidden_reason });
    await supabase.from("events").update({ performers_checked_at: now, hidden_reason }).eq("id", e.id);
    summary.events++;
  }

  const rest = await recheckMatches(
    supabase,
    opts.maxLookups - summary.performersLookedUp - old.rechecked,
    now,
    started + opts.budgetMs,
  );
  summary.rechecked = old.rechecked + rest.rechecked;
  summary.unlinked = old.unlinked + rest.unlinked;
  summary.seconds = Math.round((Date.now() - started) / 1000);
  return summary;
}

/** Read-only run for preview deployments: what would happen for these names or upcoming events. */
export async function previewPerformers(opts: { names?: string[]; events?: number; match?: string }) {
  const started = Date.now();
  if (opts.names?.length) {
    const results = [];
    for (const n of opts.names.slice(0, 8)) results.push(await lookupPerformer(n));
    return { spotify: spotifyEnabled(), results, seconds: Math.round((Date.now() - started) / 1000) };
  }
  const supabase = serviceClient();
  let query = supabase
    .from("events")
    .select("id, event_name, artist_name, description")
    .gte("date", nycToday(new Date(started)));
  if (opts.match) query = query.ilike("event_name", `%${opts.match.replace(/[%_,()]/g, "")}%`);
  const { data } = await query.order("date", { ascending: true }).limit(Math.min(opts.events ?? 10, 25));
  const events = (data ?? []) as EventRow[];
  const extracted = await extractPerformers(events);
  const cache = new Map<string, Lookup>();
  const results = [];
  for (const e of events) {
    if (Date.now() - started > 200_000) break;
    const ex = extracted.get(e.id);
    const lookups: Lookup[] = [];
    for (const n of ex?.performers ?? []) {
      const key = nameKey(n);
      if (!cache.has(key)) cache.set(key, await lookupPerformer(n));
      lookups.push(cache.get(key)!);
    }
    results.push({
      event: e.event_name,
      category: ex?.category ?? null,
      reason: ex?.reason ?? null,
      hide: ex
        ? hideDecision({
            category: ex.category,
            modelReason: ex.reason,
            eventText: eventText(e),
            performers: lookups.map((l) => ({ name: l.name, kind: l.kind, evidence: l.evidence })),
          })
        : null,
      performers: lookups.map((l) => ({
        name: l.name,
        kind: l.kind,
        description: l.description,
        evidence: l.evidence,
        links: Object.fromEntries(
          Object.entries(l).filter(([k, v]) => k.endsWith("_url") && v),
        ),
        errors: l.errors,
      })),
    });
  }
  return { spotify: spotifyEnabled(), results, seconds: Math.round((Date.now() - started) / 1000) };
}
