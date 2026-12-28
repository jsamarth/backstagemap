/**
 * Performer job: finds who plays each upcoming show, looks them up on Wikidata and
 * MusicBrainz, stores their links, and hides a show only when there is clear evidence
 * it isn't music. Spotify's API isn't used: its terms don't allow storing what it returns.
 * The Spotify links kept here are the ones Wikidata and MusicBrainz list.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import OpenAI from "openai";
import { genresIn, type Genre } from "./listingFacts.js";
import { nycToday } from "./scrapeRules.js";
import {
  combine,
  exactMusicBrainz,
  hideDecision,
  genreIdsOf,
  isNameInText,
  isUsableName,
  linksFromMusicBrainz,
  nameKey,
  pickMusicBrainz,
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

async function getJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      headers: { "User-Agent": UA, Accept: "application/json", ...(init.headers ?? {}) },
      signal: controller.signal,
    });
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

// ---------- Genres ----------

/** Up to two of our genres that a source's labels point to most. "house" alone counts as house music. */
export function genresOfLabels(labels: string[]): Genre[] {
  const votes = new Map<Genre, number>();
  for (const label of labels) for (const g of genresIn(`${label} music`)) votes.set(g, (votes.get(g) ?? 0) + 1);
  return [...votes].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([g]) => g);
}

/** English names of Wikidata items, by id. */
async function wikidataLabels(ids: string[]): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 50) {
    const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&languages=en&props=labels&ids=${ids.slice(i, i + 50).join("|")}`;
    const data = await getJson<{ entities?: Record<string, WdEntity> }>(url);
    for (const e of Object.values(data.entities ?? {})) if (e.labels?.en) labels.set(e.id, e.labels.en.value);
  }
  return labels;
}

type Known = { id: string; evidence: string | null; wikidata_id: string | null; musicbrainz_id: string | null };

/**
 * What the sources say each confirmed musician plays. Only our own broad genre is kept, for the genre
 * step (genres.ts). A performer that a source didn't answer for is left out, to be asked about again.
 */
export async function genresOfPerformers(performers: Known[], deadline: number): Promise<Map<string, Genre[]>> {
  const entities: WdEntity[] = [];
  const wdIds = [...new Set(performers.flatMap((p) => p.wikidata_id ?? []))];
  for (let i = 0; i < wdIds.length; i += 50) entities.push(...(await wikidataEntities(wdIds.slice(i, i + 50))));
  const genreIds = new Map(entities.map((e) => [e.id, genreIdsOf(e)]));
  const labels = await wikidataLabels([...new Set([...genreIds.values()].flat())]);

  const found = new Map<string, Genre[]>();
  for (const p of performers) {
    if (Date.now() > deadline) break;
    const fromWikidata = genresOfLabels((genreIds.get(p.wikidata_id ?? "") ?? []).flatMap((id) => labels.get(id) ?? []));
    if (fromWikidata.length > 0 || !p.musicbrainz_id) {
      found.set(p.id, fromWikidata);
      continue;
    }
    try {
      const { artist } = await musicBrainzById(p.musicbrainz_id);
      const tags = (artist.tags ?? []).sort((a, b) => (b.count ?? 0) - (a.count ?? 0)).slice(0, 6);
      found.set(p.id, genresOfLabels(tags.map((t) => t.name)));
    } catch (err) {
      console.warn(`[performers] genres failed for ${p.musicbrainz_id}: ${(err as Error).message}`);
    }
  }
  return found;
}

/** Adds genres to performers that have none noted yet, newest first. A dry run only returns what it found. */
export async function noteGenres(supabase: SupabaseClient, limit: number, deadline: number, dryRun = false) {
  const { data, error } = await supabase
    .from("performers")
    .select("id, name, evidence, wikidata_id, musicbrainz_id")
    .eq("kind", "musician")
    .not("evidence", "ilike", "%; genres:%")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as (Known & { name: string })[];
  const found = await genresOfPerformers(rows, deadline);
  for (const p of dryRun ? [] : rows) {
    const genres = found.get(p.id);
    if (genres) await supabase.from("performers").update({ evidence: `${p.evidence}; genres: ${genres.join(", ") || "none"}` }).eq("id", p.id);
  }
  return rows.flatMap((p) => (found.has(p.id) ? [`${p.name}: ${found.get(p.id)!.join(", ") || "none"}`] : []));
}

// ---------- One performer ----------

export interface Lookup extends PerformerResult {
  name: string;
  errors: string[];
  /** MusicBrainz didn't answer and Wikidata settled nothing, so this says little about who the act is. */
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

  const [wdItems, mbArtists] = await Promise.all([
    attempt("wikidata", async () => withoutWrongMatches(await searchWikidata(name))),
    attempt("musicbrainz search", async () => withoutWrongMatches(await searchMusicBrainz(name))),
  ]);
  // Several acts with this name, or no way to tell: a match then needs more than the name.
  const sameName = exactMusicBrainz(name, mbArtists ?? []);
  const shared = !mbArtists || sameName.length > 1;
  const onlyMbId = sameName.length === 1 ? sameName[0].id : null;

  let wd = pickWikidata(name, wdItems ?? [], { shared, onlyMbId });
  const inconclusive = !mbArtists && !wd;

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

  return {
    name,
    errors,
    inconclusive,
    ...combine({ wd, mb, mbLinks }),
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
    // Left empty after an outage, so the next run looks the name up again.
    checked_at: l.inconclusive ? null : now,
  };
}

/** True once the performers migration has been applied. */
export async function performersReady(supabase: SupabaseClient): Promise<boolean> {
  const { error } = await supabase.from("performers").select("id").limit(1);
  return !error;
}

/** Matches that rest on Spotify's API, which is no longer used, or that point to a known wrong artist. */
const WRONG = [...WRONG_MATCHES].join(",");
const OLD_MATCHES = `evidence.ilike.*spotify*,wikidata_id.in.(${WRONG}),musicbrainz_id.in.(${WRONG})`;
const UNANSWERED = "checked_at.is.null";

/** Looks performers up again. A match that no longer holds loses its links. */
async function recheck(supabase: SupabaseClient, which: string, limit: number, now: string, deadline: number) {
  const out = { rechecked: 0, unlinked: 0 };
  if (limit <= 0) return out;
  const { data, error } = await supabase
    .from("performers")
    .select("id, name, kind")
    .or(which)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) console.warn(`[performers] recheck query failed: ${error.message}`);
  let failures = 0;
  for (const p of data ?? []) {
    if (Date.now() > deadline) break;
    const l = await lookupPerformer(p.name);
    if (l.inconclusive || l.errors.some((e) => e.startsWith("wikidata"))) {
      console.warn(`[performers] recheck failed for ${p.name}: ${l.errors.join("; ")}`);
      // An outage: keep the row as it is and try again next run. One name that always fails
      // must not hold up the rest, so only stop after a few failures in a row.
      if (++failures >= 5) break;
      continue;
    }
    failures = 0;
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
  /** Musicians whose genres were looked up. */
  genres: number;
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
    genres: 0,
    errors: 0,
    seconds: 0,
  };

  if (!(await performersReady(supabase))) {
    return { ...summary, skipped: "performers tables missing: apply supabase/migrations/20261221000000_performers.sql" };
  }

  // Links from Spotify's API go at once; the acts themselves are looked up again below, a few each run.
  const { error: clearError } = await supabase
    .from("performers")
    .update({ spotify_url: null, spotify_id: null })
    .ilike("evidence", "%spotify%")
    .not("spotify_url", "is", null);
  if (clearError) console.warn(`[performers] clearing Spotify links failed: ${clearError.message}`);

  // Old matches go before new shows.
  // They get most of the run, not all of it, so new shows still move along.
  const old = await recheck(supabase, OLD_MATCHES, opts.maxLookups, now, started + opts.budgetMs * 0.7);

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
        const l = await lookupPerformer(row.name);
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

  const rest = await recheck(
    supabase,
    UNANSWERED,
    opts.maxLookups - summary.performersLookedUp - old.rechecked,
    now,
    started + opts.budgetMs,
  );
  summary.rechecked = old.rechecked + rest.rechecked;
  summary.unlinked = old.unlinked + rest.unlinked;
  try {
    // The function is stopped at 300 seconds, so this ends well before.
    summary.genres = (await noteGenres(supabase, 50, Math.min(Date.now() + 45_000, started + opts.budgetMs + 40_000))).length;
  } catch (err) {
    console.warn(`[performers] genres failed: ${(err as Error).message}`);
  }
  summary.seconds = Math.round((Date.now() - started) / 1000);
  return summary;
}

/** Read-only run for preview deployments: what would happen for these names or upcoming events. */
export async function previewPerformers(opts: { names?: string[]; events?: number; match?: string }) {
  const started = Date.now();
  if (opts.names?.length) {
    const results = [];
    for (const n of opts.names.slice(0, 5)) results.push(await lookupPerformer(n));
    return { results, seconds: Math.round((Date.now() - started) / 1000) };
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
  return { results, seconds: Math.round((Date.now() - started) / 1000) };
}
