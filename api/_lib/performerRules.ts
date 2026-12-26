/**
 * Pure helpers for the performer job: name checks, parsing Wikidata, MusicBrainz and
 * Spotify answers, and the rules that decide "musician", "not a musician" or "unknown".
 * No network calls here, so everything is unit tested.
 */
import { normalizeName } from "./scrapeRules.js";

export type PerformerKind = "musician" | "not_musician" | "unknown";

export interface PerformerLinks {
  spotify_url: string | null;
  wikipedia_url: string | null;
  bandcamp_url: string | null;
  youtube_url: string | null;
  apple_music_url: string | null;
  soundcloud_url: string | null;
  website_url: string | null;
}

export interface PerformerResult extends PerformerLinks {
  kind: PerformerKind;
  description: string | null;
  evidence: string | null;
  musicbrainz_id: string | null;
  wikidata_id: string | null;
  spotify_id: string | null;
}

export const EMPTY_LINKS: PerformerLinks = {
  spotify_url: null,
  wikipedia_url: null,
  bandcamp_url: null,
  youtube_url: null,
  apple_music_url: null,
  soundcloud_url: null,
  website_url: null,
};

export const nameKey = normalizeName;

const STOP_NAMES = new Set(
  [
    "tba", "tbd", "tbc", "special guest", "special guests", "guests", "various artists", "and friends",
    "friends", "more", "and more", "dj", "djs", "live music", "live band", "open mic", "house band",
    "resident dj", "resident djs", "headliner", "support", "lineup", "line up",
  ].map(normalizeName),
);

/**
 * Artists our listings were wrongly matched to: a local player shares the name, and no source lists
 * the local one, so the rules below can't tell. Ids from Wikidata, MusicBrainz and Spotify.
 */
export const WRONG_MATCHES = new Set([
  // Andrew Choi, the Korean singer. Ours plays jazz at Ornithology.
  "Q15229870",
  "3bc0a256-bd32-46af-ba2d-5404dce176fe",
  "7JBaynR7JFeniONqbnn1U4",
]);

export function withoutWrongMatches<T extends { id: string }>(items: T[]): T[] {
  return items.filter((i) => !WRONG_MATCHES.has(i.id));
}

/** A name worth looking up: has letters, isn't a placeholder, isn't absurdly long. */
export function isUsableName(name: string): boolean {
  const key = nameKey(name);
  return key.length >= 2 && key.length <= 80 && /[a-z]/.test(key) && !STOP_NAMES.has(key);
}

/** The model must copy names from the listing; drop any it made up. */
export function isNameInText(name: string, text: string): boolean {
  const key = nameKey(name);
  return key.length > 0 && ` ${nameKey(text)} `.includes(` ${key} `);
}

// Words in a short description ("American jazz cellist", "US comedian") that point one way or the other.
const MUSIC_WORDS =
  /\b(musician|musicians|singer|singers|songwriter|band|rapper|mc|dj|disc jockey|composer|guitarist|bassist|drummer|percussionist|pianist|keyboardist|organist|saxophonist|trumpeter|trombonist|clarinetist|clarinettist|flautist|flutist|cellist|violinist|violist|harpist|vocalist|record producer|music producer|beatmaker|musical group|musical duo|musical ensemble|music group|ensemble|orchestra|choir|jazz|hip hop|soprano|mezzo soprano|tenor|baritone|tribute act|tribute band)\b/;
const NON_MUSIC_WORDS =
  /\b(comedian|comedians|comic|stand up|standup|comedy|actor|actress|television presenter|tv host|talk show host|podcaster|podcast|magician|youtuber|influencer|author|writer|poet|politician|athlete|wrestler|chef)\b/;

export function describesMusician(text: string | null | undefined): boolean {
  return !!text && MUSIC_WORDS.test(normalizeName(text));
}

/** Points to a non-music act, and nothing in the same text points to music. */
export function describesNonMusician(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = normalizeName(text);
  return NON_MUSIC_WORDS.test(t) && !MUSIC_WORDS.test(t);
}

const NON_MUSIC_EVENT_WORDS =
  /\b(comedy|comedian|comedians|stand up|standup|improv|podcast|trivia|lecture|film screening|screening|magician|magic show)\b/;

const MUSIC_EVENT_WORDS = /\b(concert|live music|album release|record release|gig|jam|set|sets|orchestra|quartet|trio|symphony|recital)\b/;

/** The listing itself mentions music (a band, a DJ set, a concert). */
export function eventTextSaysMusic(text: string): boolean {
  return describesMusician(text) || MUSIC_EVENT_WORDS.test(normalizeName(text));
}

/** The listing itself says it's comedy, a podcast, a talk and so on. */
export function eventTextSaysNonMusic(text: string): boolean {
  return NON_MUSIC_EVENT_WORDS.test(normalizeName(text));
}

// ---------- Wikidata ----------

// Occupation IDs (P106) checked alongside descriptions.
const MUSIC_OCCUPATIONS = new Set([
  "Q639669", // musician
  "Q177220", // singer
  "Q36834", // composer
  "Q488205", // singer-songwriter
  "Q753110", // songwriter
  "Q2252262", // rapper
  "Q130857", // disc jockey
  "Q855091", // guitarist
  "Q386854", // drummer
  "Q486748", // pianist
  "Q183945", // record producer
]);
const NON_MUSIC_OCCUPATIONS = new Set([
  "Q245068", // comedian
  "Q33999", // actor
  "Q10800557", // film actor
  "Q947873", // television presenter
]);
// Properties only music artists have: Spotify, MusicBrainz, Apple Music, Bandcamp, SoundCloud, Discogs, Deezer.
const MUSIC_ID_PROPS = ["P1902", "P434", "P2850", "P3283", "P3040", "P1953", "P2722"];

interface WdClaim {
  mainsnak?: { datavalue?: { value?: unknown } };
}
export interface WdEntity {
  id: string;
  labels?: Record<string, { value: string }>;
  aliases?: Record<string, { value: string }[]>;
  descriptions?: Record<string, { value: string }>;
  claims?: Record<string, WdClaim[]>;
  sitelinks?: Record<string, { title: string }>;
}

function claimValues(e: WdEntity, prop: string): unknown[] {
  return (e.claims?.[prop] ?? []).map((c) => c.mainsnak?.datavalue?.value).filter((v) => v !== undefined);
}
function claimString(e: WdEntity, prop: string): string | null {
  const v = claimValues(e, prop)[0];
  return typeof v === "string" ? v : null;
}
function claimItemIds(e: WdEntity, prop: string): string[] {
  return claimValues(e, prop)
    .map((v) => (v && typeof v === "object" && "id" in v ? String((v as { id: string }).id) : null))
    .filter((v): v is string => !!v);
}

/** The item's name, plus its aliases of two or more words. Short aliases ("DOS", "SOAD") match too much. */
export function wikidataNames(e: WdEntity): string[] {
  const aliases = (e.aliases?.en ?? []).map((a) => a.value).filter((a) => nameKey(a).includes(" "));
  return [e.labels?.en?.value, ...aliases].filter((v): v is string => !!v);
}

/** "(1935\u20131977)", but not "(born 1965)" or a band's "(2002-)". */
const LIFE_SPAN = /\(\s*(?:c\. ?)?\d{4}\s*[-\u2013]\s*\d{4}\s*\)/;
const RECORDING = /\b(album|song|single|ep|soundtrack)\s+by\b/;

/** Could this item be playing tonight? Not if it has died, or if it is an album or a place. */
function canPerform(e: WdEntity): boolean {
  const description = e.descriptions?.en?.value ?? "";
  if (claimValues(e, "P570").length > 0 || LIFE_SPAN.test(description) || RECORDING.test(normalizeName(description))) return false;
  return claimItemIds(e, "P31").includes("Q5") || describesMusician(description);
}

export interface WdCandidate {
  id: string;
  description: string | null;
  human: boolean;
  music: boolean;
  nonMusic: boolean;
  musicbrainzId: string | null;
  spotifyId: string | null;
  links: PerformerLinks;
}

export function readWikidata(e: WdEntity): WdCandidate {
  const description = e.descriptions?.en?.value ?? null;
  const occupations = claimItemIds(e, "P106");
  const saysMusic = describesMusician(description) || occupations.some((o) => MUSIC_OCCUPATIONS.has(o));
  const saysOther = describesNonMusician(description) || occupations.some((o) => NON_MUSIC_OCCUPATIONS.has(o));
  // Comedians who release albums have Spotify and MusicBrainz IDs too, so those IDs only
  // count as music when nothing says the person is something else.
  const hasMusicIds = MUSIC_ID_PROPS.some((p) => claimValues(e, p).length > 0);
  const music = saysMusic || (hasMusicIds && !saysOther);
  const nonMusic = !saysMusic && saysOther;

  const spotifyId = claimString(e, "P1902");
  const bandcamp = claimString(e, "P3283");
  const youtube = claimString(e, "P2397");
  const apple = claimString(e, "P2850");
  const soundcloud = claimString(e, "P3040");
  const website = claimString(e, "P856");
  const enwiki = e.sitelinks?.enwiki?.title;

  return {
    id: e.id,
    description,
    human: claimItemIds(e, "P31").includes("Q5"),
    music,
    nonMusic,
    musicbrainzId: claimString(e, "P434"),
    spotifyId,
    links: {
      spotify_url: spotifyId ? `https://open.spotify.com/artist/${spotifyId}` : null,
      wikipedia_url: enwiki ? `https://en.wikipedia.org/wiki/${encodeURIComponent(enwiki.replace(/ /g, "_"))}` : null,
      bandcamp_url: bandcamp && /^[a-z0-9-]+$/i.test(bandcamp) ? `https://${bandcamp}.bandcamp.com/` : null,
      youtube_url: youtube ? `https://www.youtube.com/channel/${youtube}` : null,
      apple_music_url: apple && /^\d+$/.test(apple) ? `https://music.apple.com/us/artist/${apple}` : null,
      soundcloud_url: soundcloud ? `https://soundcloud.com/${soundcloud}` : null,
      website_url: website && /^https?:\/\//.test(website) ? website : null,
    },
  };
}

const LOCAL_HINT = /\b(american|new york|brooklyn|us|u s|united states)\b/;

/**
 * Pick the one Wikidata item this performer most likely is. Items that are neither people
 * nor music acts (a "sandcastle" object, a place) are ignored. Two plausible music matches
 * with no way to tell them apart count as no match: a wrong link is worse than none.
 * When other sources know several acts by this name (`shared`), Wikidata having only one of
 * them proves little, so the match also has to be American.
 */
export function pickWikidata(name: string, entities: WdEntity[], shared = false): WdCandidate | null {
  const key = nameKey(name);
  const candidates = entities
    .filter((e) => wikidataNames(e).some((n) => nameKey(n) === key))
    .filter(canPerform)
    .map(readWikidata)
    .filter((c) => c.human || c.music);

  const music = candidates.filter((c) => c.music);
  if (music.length === 1 && !shared) return music[0];
  if (music.length > 0) {
    const local = music.filter((c) => LOCAL_HINT.test(normalizeName(c.description ?? "")));
    return local.length === 1 ? local[0] : null;
  }
  // No music match: only a single, unambiguous person counts as evidence of something else.
  return candidates.length === 1 && candidates[0].nonMusic ? candidates[0] : null;
}

// ---------- MusicBrainz ----------

export interface MbArtist {
  id: string;
  name: string;
  score?: number;
  type?: string;
  country?: string;
  disambiguation?: string;
  area?: { name?: string };
  aliases?: { name: string }[];
  tags?: { name: string; count?: number }[];
}

export interface MbCandidate {
  id: string;
  description: string | null;
  comedy: boolean;
}

function mbIsComedy(a: MbArtist): boolean {
  if (describesNonMusician(a.disambiguation)) return true;
  return (a.tags ?? []).some((t) => /\b(comedy|stand up|standup|comedian)\b/.test(normalizeName(t.name)));
}

/** MusicBrainz artists with exactly this name. */
export function exactMusicBrainz(name: string, artists: MbArtist[]): MbArtist[] {
  const key = nameKey(name);
  return artists.filter(
    (a) =>
      (a.score ?? 100) >= 90 &&
      [a.name, ...(a.aliases ?? []).map((x) => x.name)].some((n) => nameKey(n) === key),
  );
}

/** One exact-name artist (preferring US/NYC when there are several, or the name is `shared`), or null. */
export function pickMusicBrainz(name: string, artists: MbArtist[], shared = false): MbCandidate | null {
  const exact = exactMusicBrainz(name, artists);
  let pick: MbArtist | undefined;
  if (exact.length === 1 && !shared) pick = exact[0];
  else if (exact.length > 0) {
    const local = exact.filter((a) => a.country === "US" || /new york|brooklyn/i.test(a.area?.name ?? ""));
    if (local.length === 1) pick = local[0];
  }
  return pick ? readMusicBrainz(pick) : null;
}

export function readMusicBrainz(a: MbArtist): MbCandidate {
  return { id: a.id, description: a.disambiguation || null, comedy: mbIsComedy(a) };
}

export interface MbRelation {
  type?: string;
  url?: { resource?: string };
}

/** Links from an artist's MusicBrainz URL relationships. */
export function linksFromMusicBrainz(relations: MbRelation[]): PerformerLinks & { wikidataId: string | null; spotifyId: string | null } {
  const out = { ...EMPTY_LINKS, wikidataId: null as string | null, spotifyId: null as string | null };
  for (const r of relations) {
    const url = r.url?.resource;
    if (!url) continue;
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      continue;
    }
    const host = u.hostname.replace(/^www\./, "");
    const spotify = host === "open.spotify.com" && u.pathname.match(/^\/artist\/([A-Za-z0-9]+)/);
    if (spotify) {
      out.spotifyId ??= spotify[1];
      out.spotify_url ??= `https://open.spotify.com/artist/${spotify[1]}`;
    } else if (host.endsWith("bandcamp.com")) out.bandcamp_url ??= url;
    else if (host === "youtube.com" || host === "m.youtube.com") out.youtube_url ??= url;
    else if (host === "soundcloud.com") out.soundcloud_url ??= url;
    else if (host === "music.apple.com" || host === "itunes.apple.com") out.apple_music_url ??= url;
    else if (host === "wikidata.org") out.wikidataId ??= u.pathname.match(/\/wiki\/(Q\d+)/)?.[1] ?? null;
    else if (host === "en.wikipedia.org") out.wikipedia_url ??= url;
    else if (r.type === "official homepage") out.website_url ??= url;
  }
  return out;
}

// ---------- Spotify ----------

export interface SpArtist {
  id: string;
  name: string;
  genres?: string[];
  external_urls?: { spotify?: string };
}

export interface SpCandidate {
  id: string;
  url: string;
  comedy: boolean;
}

export function exactSpotify(name: string, artists: SpArtist[]): SpArtist[] {
  const key = nameKey(name);
  return artists.filter((a) => nameKey(a.name) === key);
}

/** Exactly one Spotify artist with this exact name, or null. Same-name acts are common. */
export function pickSpotify(name: string, artists: SpArtist[]): SpCandidate | null {
  const exact = exactSpotify(name, artists);
  if (exact.length !== 1) return null;
  const a = exact[0];
  return {
    id: a.id,
    url: a.external_urls?.spotify ?? `https://open.spotify.com/artist/${a.id}`,
    comedy: (a.genres ?? []).some((g) => /comedy|stand up/.test(normalizeName(g))),
  };
}

// ---------- Combining ----------

/**
 * Merge what each source found. "Not a musician" needs a source that says so (a
 * description or a comedy tag) and no source describing them as a musician. A plain
 * MusicBrainz or Spotify entry counts as music, but not over a comedy signal, since
 * comedians release albums too. Links are only kept for musicians.
 */
export function combine(input: {
  wd: WdCandidate | null;
  mb: MbCandidate | null;
  mbLinks: PerformerLinks | null;
  sp: SpCandidate | null;
}): PerformerResult {
  const { wd, mb, mbLinks, sp } = input;
  const strongMusic = !!wd?.music || describesMusician(mb?.description);
  const nonMusicNotes = [
    wd?.nonMusic ? `Wikidata: ${wd.description}` : null,
    mb?.comedy ? `MusicBrainz: ${mb.description ?? "comedy"}` : null,
    sp?.comedy ? "Spotify: comedy" : null,
  ].filter((n): n is string => !!n);

  let kind: PerformerKind = "unknown";
  if (nonMusicNotes.length > 0 && !strongMusic) kind = "not_musician";
  else if (strongMusic || mb || sp) kind = "musician";

  const description = wd?.description ?? mb?.description ?? null;
  const evidence =
    kind === "not_musician"
      ? nonMusicNotes.join("; ")
      : kind === "musician"
        ? [wd?.music ? "Wikidata" : null, mb ? "MusicBrainz" : null, sp ? "Spotify" : null].filter(Boolean).join(", ")
        : null;

  const links: PerformerLinks = { ...EMPTY_LINKS };
  if (kind === "musician") {
    for (const k of Object.keys(links) as (keyof PerformerLinks)[]) {
      links[k] = wd?.links[k] ?? mbLinks?.[k] ?? null;
    }
    links.spotify_url ??= sp?.url ?? null;
  }

  return {
    kind,
    description,
    evidence,
    ...links,
    musicbrainz_id: mb?.id ?? wd?.musicbrainzId ?? null,
    wikidata_id: wd?.id ?? null,
    spotify_id: wd?.spotifyId ?? (links.spotify_url ? sp?.id ?? null : null),
  };
}

/**
 * Hide a show only with clear evidence, and never when a performer is a confirmed musician.
 * - The model calls it comedy, a talk and so on: a source saying a performer isn't a
 *   musician, or the listing saying so, is enough.
 * - Otherwise (the model says music or is unsure, often just guessing from a bare name):
 *   every named performer must be confirmed as something else, and the listing must not
 *   mention music.
 */
export function hideDecision(input: {
  category: string;
  modelReason: string | null;
  eventText: string;
  performers: { name: string; kind: PerformerKind; evidence: string | null }[];
}): string | null {
  const { category, modelReason, eventText, performers } = input;
  if (performers.some((p) => p.kind === "musician")) return null;
  const others = performers.filter((p) => p.kind === "not_musician");
  const evidence = others.map((p) => `${p.name} (${p.evidence})`).join(", ");
  const modelSaysOther = !["music", "unsure"].includes(category);

  if (modelSaysOther) {
    if (others.length === 0 && !eventTextSaysNonMusic(eventText)) return null;
    return `Not a music show: ${modelReason ?? category}. Evidence: ${evidence || "listing text"}`.slice(0, 300);
  }
  if (others.length === 0 || others.length !== performers.length || eventTextSaysMusic(eventText)) return null;
  return `Not a music show. Evidence: ${evidence}`.slice(0, 300);
}
