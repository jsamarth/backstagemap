// The scrape pipeline behind src/trigger/scrapeVenues.ts. One run scrapes a small batch of
// venues that are due, writes their events, and removes listings that went stale.
//
// It runs on Trigger.dev only: Vercel's acceptable use policy doesn't allow scraping, so nothing
// that Vercel serves (api/*.ts and api/cron/*.ts) may import this file.

import type { SupabaseClient } from "@supabase/supabase-js";
import OpenAI from "openai";
import { FirecrawlBudgetError, reserveFirecrawlCall } from "./firecrawlBudget.js";
import { aboutAct, aboutShow, actsFrom, around, genreFor, judgeGenres, recordGenres, stands, venueWords, wasJudged, type Act, type Judgment, type Listing } from "./genres.js";
import { fallbackGenres, isMusicVenue, isQuietArea, prioritizeVenues } from "./musicVenues.js";
import { ROBOT_NAME, RobotsBlockedError, forgetRobots, robotsAllow } from "./robots.js";
import {
  FAIL_THRESHOLD,
  STALE_EVENT_DAYS,
  cleanEvents,
  compactViewcy,
  deferredScrapedAt,
  dueVenuesFilter,
  extractEventsTool,
  homepageSystemPrompt,
  htmlToText,
  identifyCalendarUrlsTool,
  linksIn,
  mergeShows,
  nycToday,
  pageAbout,
  pageToText,
  resolveSubUrls,
  showKey,
  showListPages,
  sitemapUrls,
  spellOutClub,
  stripImageCaptions,
  isGrounded,
  normalizeName,
  subUrlsSystemPrompt,
  viewcyTimesToNewYork,
  type ExtractedEvent,
} from "./scrapeRules.js";
import { genresIn, isSettled, type Price } from "./listingFacts.js";
import {
  PRICES_SINCE,
  actSites,
  canBeActsSite,
  housePrice,
  houseMinimum,
  explicitHouseMinimumLines,
  houseRules,
  infoPages,
  namesDate,
  onOwnSite,
  priceFromShowPage,
  priceLines,
  pricesPrompt,
  pricesSystemPrompt,
  reportPricesTool,
  showPages,
  showsToCheck,
  soldElsewhere,
  withSavedPrice,
  type PageRead,
  type ShowPage,
} from "./showPrices.js";
import { serviceClient } from "./supabase.js";
import { readGoogleCalendars } from "./googleCalendars.js";
import { jamNames, saveJams } from "./jams.js";
import { ALL_ITS_OWN, foldRecurring, setGenres } from "./recurring.js";
import { fetchAll } from "./listings.js";
import { saveRead } from "./proof.js";
import { mergeReason, recordVetting, vetShows, type Candidate } from "./vetting.js";
import {
  REREAD,
  RULES_SINCE,
  startPage,
  canBeEmpty,
  isOutdated,
  isReread,
  listsNoShows,
  placeCheck,
  readsOnePage,
  scheduleOf,
  trustedText,
  type KnownVenue,
} from "./venueRules.js";

const MODEL = "gpt-4o-mini";
export const USER_AGENT = "Mozilla/5.0 (compatible; BackstageMapBot/1.0; +https://www.backstagemap.com)";
const MIN_PAGE_CHARS = 1200; // Shorter plain-fetch pages are usually JavaScript shells.
const MAX_MODEL_CHARS = 60_000;
// Some calendars ask another site for their shows after the page has loaded.
const RENDER_WAIT_MS = 5_000;
const VENUE_TIMEOUT_MS = 150_000;
// Reading more pages for prices starts only this early into a venue, and stops in time for the rest.
const PRICES_START_BY_MS = 90_000;
const PRICES_STOP_BY_MS = 100_000;
// The same for genres, which come last. Up to this many show pages are opened for them.
const GENRES_START_BY_MS = 105_000;
const GENRES_READ_UNTIL_MS = 115_000;
const MAX_GENRE_PAGES = 12;
const MAX_ACT_SITES = 9;

export function openaiClient(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not set");
  return new OpenAI({ apiKey });
}

export async function fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

type PageText = { text: string; /** From pageAbout(). */ about?: string; provider: "fetch" | "firecrawl"; warning?: string };

async function checkRobots(url: string): Promise<void> {
  if (!(await robotsAllow(url, USER_AGENT))) {
    throw new RobotsBlockedError(`${url} is off limits to ${ROBOT_NAME} in the site's robots.txt`);
  }
}

/** Reads a page through Firecrawl, which runs its JavaScript. Spends one call of today's allowance. */
async function renderPage(supabase: SupabaseClient, url: string, likely = true): Promise<string> {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) throw new Error("FIRECRAWL_API_KEY is not set");
  await checkRobots(url);
  if (!(await reserveFirecrawlCall(supabase, likely))) {
    throw new FirecrawlBudgetError(`${url} needs Firecrawl, but today's allowance is spent`);
  }
  const res = await fetchWithTimeout(
    "https://api.firecrawl.dev/v2/scrape",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url, formats: ["markdown"], onlyMainContent: false, waitFor: RENDER_WAIT_MS }),
    },
    60_000,
  );
  const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string; data?: { markdown?: string } };
  const markdown = data.data?.markdown ?? "";
  if (res.ok && data.success && markdown.trim()) return compactViewcy(viewcyTimesToNewYork(markdown));
  throw new Error(`Firecrawl ${res.status}: ${data.error ?? "no content"}`);
}

/**
 * Reads a page as text. Tries a plain fetch first (free), and only uses Firecrawl
 * for pages that need JavaScript, which keeps Firecrawl credits for where they matter.
 * Throws FirecrawlBudgetError when a page needs Firecrawl and today's allowance is spent,
 * and RobotsBlockedError when the site asks robots not to read the page.
 */
export async function getPageText(supabase: SupabaseClient, url: string, likely = true): Promise<PageText> {
  await checkRobots(url);
  let fetchProblem = "";
  let thinText = "";
  let about = "";
  try {
    const res = await fetchWithTimeout(
      url,
      { headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" }, redirect: "follow" },
      15_000,
    );
    // A redirect can lead to another site, with rules of its own.
    if (res.url && new URL(res.url).origin !== new URL(url).origin) await checkRobots(res.url);
    const type = res.headers.get("content-type") ?? "";
    if (res.ok && type.includes("html")) {
      const html = await res.text();
      const calendar = await readGoogleCalendars(html);
      const text = [calendar, pageToText(html, res.url || url)].filter(Boolean).join("\n\n");
      about = pageAbout(html);
      if (calendar || text.length >= MIN_PAGE_CHARS) return { text, about, provider: "fetch" };
      thinText = text;
      fetchProblem = `thin page (${text.length} chars)`;
    } else {
      fetchProblem = `HTTP ${res.status} ${type}`.trim();
    }
  } catch (err) {
    if (err instanceof RobotsBlockedError) throw err;
    fetchProblem = (err as Error).message;
  }

  if (process.env.FIRECRAWL_API_KEY) {
    try {
      return { text: await renderPage(supabase, url, likely), about, provider: "firecrawl" };
    } catch (err) {
      if (err instanceof FirecrawlBudgetError || err instanceof RobotsBlockedError) throw err;
      fetchProblem += `; ${(err as Error).message}`;
    }
  }

  if (thinText.length >= 300) {
    console.warn(`[pipeline] using thin page for ${url}: ${fetchProblem}`);
    return { text: thinText, about, provider: "fetch", warning: fetchProblem };
  }
  throw new Error(`Could not read ${url}: ${fetchProblem}`);
}

function argsOf(call: OpenAI.Chat.Completions.ChatCompletionMessageFunctionToolCall): Record<string, unknown> {
  try {
    return JSON.parse(call.function.arguments) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function analyzeHomepage(openai: OpenAI, text: string, today: string, trace?: string) {
  const completion = await openai.chat.completions.create({
    model: MODEL,
    temperature: 0,
    messages: [
      { role: "system", content: homepageSystemPrompt(today) },
      { role: "user", content: spellOutClub(stripImageCaptions(text)).slice(0, MAX_MODEL_CHARS) },
    ],
    tools: [extractEventsTool, identifyCalendarUrlsTool],
    tool_choice: "auto",
  });
  console.info(JSON.stringify({ workflow: "scrape", stage: "home_model", trace, model: MODEL, usage: completion.usage }));
  let events: unknown[] = [];
  let urls: string[] = [];
  for (const call of completion.choices[0]?.message?.tool_calls ?? []) {
    if (call.type !== "function") continue;
    const args = argsOf(call);
    if (call.function.name === "extract_events" && Array.isArray(args.events)) events = args.events;
    if (call.function.name === "identify_calendar_urls" && Array.isArray(args.urls)) {
      urls = args.urls.filter((u): u is string => typeof u === "string");
    }
  }
  return { events, urls };
}

export async function analyzeCalendar(openai: OpenAI, venueName: string, text: string, today: string, trace?: string): Promise<unknown[]> {
  const completion = await openai.chat.completions.create({
    model: MODEL,
    temperature: 0,
    messages: [
      { role: "system", content: subUrlsSystemPrompt(today, venueName) },
      { role: "user", content: spellOutClub(stripImageCaptions(text)).slice(0, MAX_MODEL_CHARS) },
    ],
    tools: [extractEventsTool],
    tool_choice: { type: "function", function: { name: "extract_events" } },
  });
  console.info(JSON.stringify({ workflow: "scrape", stage: "calendar_model", trace, venue: venueName, model: MODEL, usage: completion.usage }));
  const call = completion.choices[0]?.message?.tool_calls?.[0];
  if (!call || call.type !== "function") return [];
  const args = argsOf(call);
  return Array.isArray(args.events) ? args.events : [];
}

type Clean = (raw: unknown[], text: string) => ExtractedEvent[];

const KEEP_VENUES_MS = 10 * 60_000;
const keptVenues = new WeakMap<SupabaseClient, { until: number; list: Promise<KnownVenue[]> }>();

/** Every venue's name and address, read once for a whole batch. */
function knownVenues(supabase: SupabaseClient): Promise<KnownVenue[]> {
  const kept = keptVenues.get(supabase);
  if (kept && kept.until > Date.now()) return kept.list;
  const list = fetchAll<KnownVenue>((from, to) => supabase.from("venues").select("id, name, address").order("id").range(from, to));
  const entry = { until: Date.now() + KEEP_VENUES_MS, list };
  keptVenues.set(supabase, entry);
  // A failed load must not be remembered.
  list.catch(() => {
    if (keptVenues.get(supabase) === entry) keptVenues.delete(supabase);
  });
  return list;
}

/** Checks what the model found against the page and against what we know about this venue. */
async function cleanerFor(supabase: SupabaseClient, venue: { id: string; name: string }, today: string): Promise<Clean> {
  const list = await knownVenues(supabase).catch((err) => {
    // Without the list, only shows at another venue we know get through.
    console.warn(`[pipeline] venue names failed for ${venue.name}: ${(err as Error).message}`);
    return [];
  });
  const known = {
    isHere: placeCheck(venue, list),
    scheduleOf: (eventName: string) => scheduleOf(venue.id, eventName),
  };
  return (raw, text) => cleanEvents(raw, today, trustedText(venue.id, text), known);
}

/**
 * Second look at a known music venue that seems to have no shows. Many calendars load
 * their shows with JavaScript but still have enough menu text to pass for a full page, so
 * the plain fetch finds nothing. Reads one page through Firecrawl: the first calendar page,
 * or the homepage if there is none. Returns null when there is nothing new to read.
 */
export async function rereadWithBrowser(
  supabase: SupabaseClient,
  openai: OpenAI,
  venue: { name: string; website_url: string },
  subUrls: string[],
  readByFetch: Set<string>,
  today: string,
  clean: Clean = (raw, text) => cleanEvents(raw, today, text),
): Promise<{ events: ExtractedEvent[]; source: string; text: string } | null> {
  const source = subUrls[0] ?? venue.website_url;
  if (!process.env.FIRECRAWL_API_KEY || !isMusicVenue(venue.name) || !readByFetch.has(source)) return null;
  try {
    const text = await renderPage(supabase, source);
    return { events: clean(await analyzeCalendar(openai, venue.name, text, today), text), source, text };
  } catch (err) {
    if (err instanceof FirecrawlBudgetError || err instanceof RobotsBlockedError) throw err;
    console.warn(`[pipeline] second look failed for ${source}: ${(err as Error).message}`);
    return null;
  }
}

/**
 * Pages that list shows, found without the model: among the links of a page, or else in the site's
 * sitemap. Some sites draw their menu with JavaScript, so their homepage seems to link nowhere.
 */
export async function findShowPages(text: string, url: string): Promise<string[]> {
  let found = showListPages(linksIn(text), url);
  if (found.length === 0) found = showListPages(await readSitemap(url), url);
  const allowed = await Promise.all(found.map((u) => robotsAllow(u, USER_AGENT)));
  return found.filter((_, i) => allowed[i]);
}

async function readSitemap(url: string): Promise<string[]> {
  const read = async (address: string): Promise<string[]> => {
    try {
      if (!(await robotsAllow(address, USER_AGENT))) return [];
      const res = await fetchWithTimeout(address, { headers: { "user-agent": USER_AGENT }, redirect: "follow" }, 8_000);
      return res.ok ? sitemapUrls((await res.text()).slice(0, 2_000_000)) : [];
    } catch {
      return [];
    }
  };
  const urls = await read(new URL("/sitemap.xml", url).toString());
  // Large sites split it. The part about pages is the one with the calendar.
  const part = urls.length > 0 && urls.every((u) => /\.xml\b/i.test(u)) ? (urls.find((u) => /page/i.test(u)) ?? urls[0]) : null;
  return part && URL.canParse(part) && new URL(part).hostname.replace(/^www\./, "") === new URL(url).hostname.replace(/^www\./, "")
    ? read(part)
    : urls;
}

/** The pages to read after the homepage. Looks further when the model saw no calendar and the homepage lists no shows. */
async function calendarPages(picked: string[], homeText: string, url: string, homeHasShows: boolean): Promise<string[]> {
  const chosen = resolveSubUrls(picked, url);
  if (homeHasShows || showListPages(chosen, url).length > 0) return chosen;
  return resolveSubUrls([...(await findShowPages(homeText, url)), ...chosen], url);
}

/** A page on the venue's own site, by plain fetch only. Null when it can't or shouldn't be read. */
export async function readOwnPage(url: string, pages: PageRead[]): Promise<string | null> {
  try {
    await checkRobots(url);
    const res = await fetchWithTimeout(
      url,
      { headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" }, redirect: "follow" },
      10_000,
    );
    if (res.url && !onOwnSite(res.url, pages)) return null;
    if (res.url && new URL(res.url).origin !== new URL(url).origin) await checkRobots(res.url);
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) return null;
    return pageToText(await res.text(), res.url || url);
  } catch {
    return null;
  }
}

/** What an act's own website says about its music, by plain fetch only. Empty when it can't be read or says nothing. */
async function readActsSite(name: string, url: string, pages: PageRead[]): Promise<string> {
  try {
    await checkRobots(url);
    const res = await fetchWithTimeout(
      url,
      { headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" }, redirect: "follow" },
      10_000,
    );
    if (res.url && !canBeActsSite(res.url, pages)) return "";
    if (res.url && new URL(res.url).origin !== new URL(url).origin) await checkRobots(res.url);
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) return "";
    const html = await res.text();
    return aboutAct(name, htmlToText(html, res.url || url), pageAbout(html));
  } catch {
    return "";
  }
}

/** Pages of single shows read in this scrape, by address. */
type PagesOfShows = Map<string, Promise<string | null>>;

/**
 * Looks past the calendar for the shows that still have no sure price: on each show's own page,
 * then for the venue's usual price. Returns the shows whose price or last look changed.
 */
export async function findPrices(
  openai: OpenAI,
  events: ExtractedEvent[],
  pages: PageRead[],
  stopAt: number,
  now = new Date(),
  // Several nights of one show can share a page, and findGenres reads the same pages.
  texts: PagesOfShows = new Map(),
): Promise<ExtractedEvent[]> {
  const links = showPages(events, pages);
  const queue = showsToCheck(events, links);
  const unpriced = events.filter((e) => !isSettled(e));
  const needsMinimum = events.some((e) => !e.minimum_spend_required && !e.price_checked_at);
  if (queue.length === 0 && unpriced.length === 0 && !needsMinimum) return [];

  const info = unpriced.length > 0 || needsMinimum ? await Promise.all(infoPages(pages).map((url) => readOwnPage(url, pages))) : [];
  const venueLines = [...pages.map((p) => p.text), ...info].map((t) => priceLines(t ?? "", 15)).filter(Boolean).join("\n");

  const read: ShowPage[] = [];
  const looked: ExtractedEvent[] = [];
  const verifiedSources = new Map<string, string>();
  const reader = async () => {
    while (queue.length > 0 && Date.now() < stopAt) {
      const event = queue.shift()!;
      const url = links.get(showKey(event))!;
      if (!texts.has(url)) texts.set(url, readOwnPage(url, pages));
      const text = await texts.get(url)!;
      looked.push(event);
      if (text && isGrounded(event, normalizeName(text)) && namesDate(text, event.date)) verifiedSources.set(showKey(event), url);
      if (text && priceLines(text)) read.push({ event, text, otherNames: events.map((e) => e.event_name) });
    }
  };
  await Promise.all(Array.from({ length: 3 }, reader));

  let said: Record<string, unknown> = {};
  if (read.length > 0 || venueLines) {
    const completion = await openai.chat.completions.create(
      {
        model: MODEL,
        temperature: 0,
        messages: [
          { role: "system", content: pricesSystemPrompt },
          { role: "user", content: pricesPrompt(read, venueLines).slice(0, MAX_MODEL_CHARS) },
        ],
        tools: [reportPricesTool],
        tool_choice: { type: "function", function: { name: "report_prices" } },
      },
      { timeout: 25_000, maxRetries: 0 },
    );
    const call = completion.choices[0]?.message?.tool_calls?.[0];
    if (call?.type === "function") said = argsOf(call);
  }

  const found = new Map<string, Price>();
  for (const row of Array.isArray(said.shows) ? (said.shows as { show?: unknown; price_text?: unknown }[]) : []) {
    const page = read[Number(row?.show) - 1];
    const price = page && priceFromShowPage(page, row.price_text);
    if (price) found.set(showKey(page.event), price);
  }
  const rules = houseRules([...(Array.isArray(said.house) ? said.house : []), ...explicitHouseMinimumLines(venueLines)], venueLines);
  const sold = soldElsewhere(events, pages);
  const wasLookedAt = new Set(looked.map(showKey));
  return events.flatMap((e) => {
    const price = found.get(showKey(e)) ?? (isSettled(e) || sold.has(showKey(e)) ? null : housePrice(e, rules));
    const minimum = houseMinimum(e, rules);
    if (!price && !minimum && !wasLookedAt.has(showKey(e))) return [];
    const admission = price && (isSettled(price) || !isSettled(e)) ? price : null;
    return [{ ...e, ...admission, source_url_hint: verifiedSources.get(showKey(e)), minimum_spend_required: e.minimum_spend_required || price?.minimum_spend_required || minimum?.minimum_spend_required, minimum_spend_amount: e.minimum_spend_amount ?? price?.minimum_spend_amount ?? minimum?.minimum_spend_amount, price_checked_at: now.toISOString() }];
  });
}

/**
 * The most likely genre of each show, from the listing, the show's own page, what is known about who
 * plays and how the venue describes itself. Opens the pages of shows whose listing names no genre,
 * and the act's own website when the listing links to it.
 */
export async function findGenres(
  openai: OpenAI,
  venueName: string,
  events: ExtractedEvent[],
  pages: PageRead[],
  acts: Map<string, Act[]>,
  texts: PagesOfShows,
  stopAt: number,
): Promise<Map<string, Judgment>> {
  const links = showPages(events, pages);
  const queue = [
    ...new Set(
      events
        .filter((e) => e.genres.length !== 1)
        .sort((a, b) => a.date.localeCompare(b.date))
        .flatMap((e) => links.get(showKey(e)) ?? []),
    ),
  ]
    .filter((url) => !texts.has(url))
    .slice(0, MAX_GENRE_PAGES);
  const reader = async () => {
    while (queue.length > 0 && Date.now() < stopAt) {
      const url = queue.shift()!;
      texts.set(url, readOwnPage(url, pages));
      await texts.get(url);
    }
  };
  await Promise.all(Array.from({ length: 3 }, reader));

  const sites = actSites(events, pages);
  const onSites = new Map<string, string>();
  const toVisit = events.filter((e) => e.genres.length !== 1 && sites.has(showKey(e))).slice(0, MAX_ACT_SITES);
  const siteReader = async () => {
    while (toVisit.length > 0 && Date.now() < stopAt) {
      const e = toVisit.shift()!;
      onSites.set(showKey(e), await readActsSite(e.event_name, sites.get(showKey(e))!, pages));
    }
  };
  await Promise.all(Array.from({ length: 3 }, siteReader));

  const names = [...new Set(events.map((e) => e.event_name))];
  const listings = await Promise.all(
    events.map(async (e) => {
      const own = await texts.get(links.get(showKey(e)) ?? "");
      return {
        ...e,
        onCalendar: pages.map((p) => around(e.event_name, p.text, names)).sort((a, b) => b.length - a.length)[0],
        onOwnPage: own ? aboutShow(e.event_name, own) : undefined,
        onActsSite: onSites.get(showKey(e)),
        acts: acts.get(showKey(e)),
      };
    }),
  );
  const about = pages.map((p) => p.about ?? "").find((a) => genresIn(a).length > 0);
  return judgeGenres(openai, venueName, listings as Listing[], venueWords(pages[0]?.text ?? "", about));
}

export type DueVenue = {
  id: string;
  name: string;
  website_url: string;
  scrape_status: string;
  scrape_fail_count: number | null;
  last_scraped_at: string | null;
  extracted_at: string | null;
  address?: string | null;
};

export type VenueResult = {
  venueId: string;
  name: string;
  status: "extracted" | "no_events" | "error" | "deferred" | "blocked";
  events: number;
  removed: number;
  provider?: string;
  error?: string;
};

type Saved = {
  /** What is known about who plays, such as "American jazz cellist", by show. */
  notes: Map<string, string[]>;
  acts: Map<string, Act[]>;
  /** Genres that an earlier run settled on. Empty when none did, or when it used older rules. */
  genres: Map<string, string[]>;
  prices: Map<string, Price>;
  /** Why a show is hidden, or null when it is on the site. Not set when that couldn't be read. */
  hidden: Map<string, string | null> | null;
};

/**
 * The vetting step: decides for each show, before it is saved, whether it is music. The answers go
 * into `hidden`. Returns false when some weren't checked, and then vet-listings tries again.
 */
async function vet(openai: OpenAI, venue: Pick<DueVenue, "name">, events: ExtractedEvent[], page: string, { hidden, notes }: Saved) {
  if (!hidden) return false;
  const pending = () => { for (const e of events) if (!hidden.has(showKey(e))) hidden.set(showKey(e), "Vetting: pending source check"); };
  if (events.length === 0) return true;
  try {
    const reasons = await vetShows(openai, venue.name, events.map((e) => ({ ...e, notes: notes.get(showKey(e)), hidden_reason: hidden.get(showKey(e)) }) as Candidate), page);
    for (const e of events) if (reasons.has(e.event_name)) hidden.set(showKey(e), mergeReason(hidden.get(showKey(e)) ?? null, reasons.get(e.event_name)));
    pending();
    return events.every((e) => reasons.has(e.event_name));
  } catch (err) {
    pending();
    console.warn(`[pipeline] vetting failed for ${venue.name}: ${(err as Error).message}`);
    return false;
  }
}

/** What earlier runs learned about this venue's shows from other pages and sources. */
async function savedShows(supabase: SupabaseClient, venueId: string, today: string): Promise<Saved> {
  const judged = await wasJudged(supabase, venueId);
  const { data, error } = await supabase
    .from("show_details")
    .select(
      "date, event_name, event_type, hidden_reason, genres, price_type, price_amount, price_confidence, price_checked_at, minimum_spend_required, minimum_spend_amount, event_performers(performers(name, kind, description, evidence))",
    )
    .eq("venue_id", venueId)
    .gte("date", today);
  // Only genres and prices depend on this, so a failed read shouldn't cost the venue its shows.
  if (error) console.warn(`[pipeline] saved shows failed for ${venueId}: ${error.message}`);
  type Row = Price & {
    date: string;
    event_name: string;
    event_type: string;
    hidden_reason: string | null;
    genres: string[] | null;
    event_performers: { performers: { name: string; kind: string; description: string | null; evidence: string | null } | null }[];
  };
  const rows = (data ?? []) as unknown as Row[];
  const actsIn = (row: Row) => actsFrom(row.event_performers.map((p) => p.performers));
  return {
    notes: new Map(
      rows.map((row) => [
        showKey(row),
        row.event_performers.flatMap(({ performers: p }) => (p?.kind === "musician" && p.description ? [p.description] : [])),
      ]),
    ),
    acts: new Map(rows.map((row) => [showKey(row), actsIn(row)])),
    genres: new Map(judged ? rows.flatMap((row) => (row.genres?.length && stands(row, row.genres, actsIn(row)) ? [[showKey(row), row.genres] as const] : [])) : []),
    prices: new Map(rows.map((row) => [showKey(row), row])),
    hidden: error ? null : new Map(rows.map((row) => [showKey(row), row.hidden_reason])),
  };
}

async function upsertEvents(
  supabase: SupabaseClient,
  venue: Pick<DueVenue, "id" | "name">,
  events: ExtractedEvent[],
  sourceUrl: string,
  parsedAt: string,
  { notes, genres, hidden }: Saved,
  pages: PageRead[] = [],
) {
  if (events.length === 0) return;
  const rows = events.map((e) => ({
    venue_id: venue.id,
    event_name: e.event_name,
    artist_name: e.artist_name ?? null,
    date: e.date,
    time_start: e.time_start ?? null,
    time_end: e.time_end ?? null,
    later_times: e.later_times,
    price_type: e.price_type,
    price_amount: e.price_amount,
    price_confidence: e.price_confidence,
    price_checked_at: e.price_checked_at,
    minimum_spend_required: e.minimum_spend_required ?? false,
    minimum_spend_amount: e.minimum_spend_amount ?? null,
    // Words in the listing stand in until the genre step has judged the show.
    genres: genres.get(showKey(e)) ?? (e.genres.length > 0 ? e.genres : fallbackGenres(venue.name, notes.get(showKey(e)))),
    description: e.description ?? null,
    event_type: e.event_type,
    source_url: e.source_url_hint ?? pages.find((p) => isGrounded(e, normalizeName(p.text)) && namesDate(p.text, e.date))?.url ?? pages.find((p) => isGrounded(e, normalizeName(p.text)))?.url ?? sourceUrl,
    parsed_at: parsedAt,
    ...ALL_ITS_OWN,
    hidden_reason: hidden ? hidden.get(showKey(e)) ?? null : "Vetting: pending source check",
  }));
  const { error } = await supabase.from("events").upsert(rows, { onConflict: "venue_id,date,event_name" });
  if (error) throw new Error(`Event upsert failed: ${error.message}`);
}

/** Saves what the genre step decided. */
async function saveGenres(supabase: SupabaseClient, venueId: string, today: string, shows: ExtractedEvent[], judgments: Map<string, Judgment>) {
  const { data, error } = await supabase.from("events").select("id, date, event_name").eq("venue_id", venueId).gte("date", today);
  if (error) throw new Error(error.message);
  const ids = new Map(((data ?? []) as { id: string; date: string; event_name: string }[]).map((row) => [showKey(row), row.id]));
  const byGenre = new Map<string, string[]>();
  for (const e of shows) {
    const genre = genreFor(e as Listing, judgments)?.join();
    const id = ids.get(showKey(e));
    if (genre !== undefined && id) byGenre.set(genre, [...(byGenre.get(genre) ?? []), id]);
  }
  for (const [genre, rows] of byGenre) await setGenres(supabase, rows, genre ? [genre] : []);
}

/** Deletes this venue's future events that the latest scrape did not confirm. */
async function removeUnconfirmed(supabase: SupabaseClient, venueId: string, today: string, before: string) {
  let stale = supabase
    .from("events")
    .delete()
    .eq("venue_id", venueId)
    .gte("date", today)
    .or(`parsed_at.is.null,parsed_at.lt."${before}"`);
  // Jams from our own list aren't on the venue's calendar, so not finding them there means nothing.
  const jams = jamNames(venueId);
  if (jams.length > 0) stale = stale.not("event_name", "in", `(${jams.map((name) => `"${name}"`).join(",")})`);
  const { data, error } = await stale.select("id");
  if (error) throw new Error(`Stale event cleanup failed: ${error.message}`);
  return data?.length ?? 0;
}

/**
 * Shows that this scrape couldn't confirm stay when a calendar page went unread. An amount read
 * before the price rules were corrected goes, because nothing will read it again.
 */
async function dropOldAmounts(supabase: SupabaseClient, venueId: string, today: string) {
  const { error } = await supabase
    .from("events")
    .update({ price_amount: null, price_confidence: null, price_checked_at: null })
    .eq("venue_id", venueId)
    .gte("date", today)
    .lt("parsed_at", PRICES_SINCE)
    .not("price_amount", "is", null);
  if (error) console.warn(`[pipeline] old prices stayed: ${error.message}`);
}

export async function processVenue(
  supabase: SupabaseClient,
  openai: OpenAI,
  venue: DueVenue,
  today: string,
): Promise<VenueResult> {
  const startedAt = new Date().toISOString();
  venue = { ...venue, website_url: startPage(venue.id, venue.website_url) };
  if (isOutdated(venue.id)) {
    const removed = await removeUnconfirmed(supabase, venue.id, today, startedAt);
    await supabase
      .from("venues")
      .update({ scrape_status: "no_events", extracted_at: startedAt, scrape_error: null, scrape_fail_count: 0 })
      .eq("id", venue.id);
    return { venueId: venue.id, name: venue.name, status: "no_events", events: 0, removed };
  }
  // Nothing to read, and hideRepeats keeps what was saved for it off the site.
  if (listsNoShows(venue)) {
    await supabase
      .from("venues")
      .update({ scrape_status: "no_events", extracted_at: startedAt, scrape_error: null, scrape_fail_count: 0 })
      .eq("id", venue.id);
    return { venueId: venue.id, name: venue.name, status: "no_events", events: 0, removed: 0 };
  }
  // Music venues, and any venue whose last scrape found shows, get first call on Firecrawl.
  const likely = isMusicVenue(venue.name) || venue.scrape_status === "extracted" || REREAD.includes(venue.id);
  const home = await getPageText(supabase, venue.website_url, likely);
  const homeResult = await analyzeHomepage(openai, home.text, today, `${venue.id}:${startedAt}`);
  const saved = await savedShows(supabase, venue.id, today);
  // A saved price would outlive the mistake that this scrape is here to correct.
  if (isReread(venue)) saved.prices.clear();
  const check = await cleanerFor(supabase, venue, today);
  const clean = (raw: unknown[], text: string) =>
    check(raw, text).map((e) => withSavedPrice(e, saved.prices.get(showKey(e)), new Date(startedAt)));
  const homeEvents = clean(homeResult.events, home.text);
  console.info(JSON.stringify({ workflow: "scrape", stage: "home_clean", trace: `${venue.id}:${startedAt}`, source: venue.website_url, provider: home.provider, candidates: homeResult.events.length, accepted: homeEvents.length }));
  const pagesRead: PageRead[] = [{ url: venue.website_url, text: home.text, about: home.about }];
  let allVetted = await vet(openai, venue, homeEvents, home.text, saved);
  await upsertEvents(supabase, venue, homeEvents, venue.website_url, new Date().toISOString(), saved, pagesRead);

  const rawEvents = [...homeResult.events];
  // Follow up to 3 calendar pages the model pointed to.
  const subUrls = readsOnePage(venue.id) ? [] : await calendarPages(homeResult.urls, home.text, venue.website_url, homeEvents.length > 0);
  let calendarEvents: ExtractedEvent[] = [];
  let calendarSource = venue.website_url;
  // Why a calendar page went unread, if one did.
  let calendarSkipped: FirecrawlBudgetError | RobotsBlockedError | null = null;
  const readByFetch = new Set(home.provider === "fetch" ? [venue.website_url] : []);
  if (subUrls.length > 0) {
    const pages = await Promise.allSettled(subUrls.map((u) => getPageText(supabase, u, likely)));
    const parts: string[] = [];
    pages.forEach((p, i) => {
      if (p.status === "fulfilled") {
        if (parts.length === 0) calendarSource = subUrls[i];
        parts.push(`## Source: ${subUrls[i]}\n\n${p.value.text}`);
        pagesRead.push({ url: subUrls[i], text: p.value.text, about: p.value.about });
        if (p.value.provider === "fetch") readByFetch.add(subUrls[i]);
      } else if (p.reason instanceof FirecrawlBudgetError || p.reason instanceof RobotsBlockedError) {
        calendarSkipped = p.reason;
      }
    });
    if (parts.length > 0) {
      const calendarText = parts.join("\n\n---\n\n");
      const raw = await analyzeCalendar(openai, venue.name, calendarText, today, `${venue.id}:${startedAt}`);
      rawEvents.push(...raw);
      // The calendar often knows more than the homepage, such as a second set or a price, so a
      // show on both is merged and saved again. mergeShows returns the others as the same objects.
      const unchanged = new Set(homeEvents);
      const cleaned = clean(raw, calendarText);
      console.info(JSON.stringify({ workflow: "scrape", stage: "calendar_clean", trace: `${venue.id}:${startedAt}`, sources: subUrls, candidates: raw.length, accepted: cleaned.length }));
      calendarEvents = mergeShows([...homeEvents, ...cleaned]).filter((e) => !unchanged.has(e));
      allVetted = (await vet(openai, venue, calendarEvents, calendarText, saved)) && allVetted;
      await upsertEvents(supabase, venue, calendarEvents, calendarSource, new Date().toISOString(), saved, pagesRead);
    }
  }

  // A New Year's party without music, say, is no sign that we could read the venue's calendar.
  if ([...homeEvents, ...calendarEvents].every((e) => saved.hidden?.get(showKey(e))) && !calendarSkipped) {
    const second = await rereadWithBrowser(supabase, openai, venue, subUrls, readByFetch, today, check);
    if (second) {
      const known = calendarEvents;
      const found = second.events.map((e) => withSavedPrice(e, saved.prices.get(showKey(e)), new Date(startedAt)));
      calendarSource = second.source;
      pagesRead.push({ url: second.source, text: second.text });
      allVetted = (await vet(openai, venue, found, second.text, saved)) && allVetted;
      await upsertEvents(supabase, venue, found, second.source, new Date().toISOString(), saved, pagesRead);
      calendarEvents = mergeShows([...known, ...found]);
    }
  }

  const total = mergeShows([...homeEvents, ...calendarEvents]).length;
  // The shows are saved by now, so trouble here only leaves a price or a genre unknown until the next run.
  const began = Date.parse(startedAt);
  const showTexts: PagesOfShows = new Map();
  if (total > 0 && Date.now() - began < PRICES_START_BY_MS) {
    try {
      const onCalendar = new Set(calendarEvents.map(showKey));
      const homeOnly = homeEvents.filter((e) => !onCalendar.has(showKey(e)));
      const priced = await findPrices(openai, [...homeOnly, ...calendarEvents], pagesRead, began + PRICES_STOP_BY_MS, new Date(), showTexts);
      const parsedAt = new Date().toISOString();
      await upsertEvents(supabase, venue, priced.filter((e) => !onCalendar.has(showKey(e))), venue.website_url, parsedAt, saved, pagesRead);
      await upsertEvents(supabase, venue, priced.filter((e) => onCalendar.has(showKey(e))), calendarSource, parsedAt, saved, pagesRead);
    } catch (err) {
      console.warn(`[pipeline] prices failed for ${venue.name}: ${(err as Error).message}`);
    }
  }
  let allJudged = false;
  if (total > 0 && Date.now() - began < GENRES_START_BY_MS) {
    try {
      const shows = mergeShows([...homeEvents, ...calendarEvents]).filter(
        (e) => !saved.hidden?.get(showKey(e)) && !saved.genres.has(showKey(e)) && !jamNames(venue.id).includes(e.event_name),
      );
      const judgments = await findGenres(openai, venue.name, shows, pagesRead, saved.acts, showTexts, began + GENRES_READ_UNTIL_MS);
      await saveGenres(supabase, venue.id, today, shows, judgments);
      allJudged = true;
    } catch (err) {
      console.warn(`[pipeline] genres failed for ${venue.name}: ${(err as Error).message}`);
    }
  }
  // An unread calendar says nothing about the venue's shows, so don't mark it empty.
  if (total === 0 && calendarSkipped) throw calendarSkipped;
  // Only prune when this scrape found shows, or when a venue came up empty twice in a row,
  // so one bad read never wipes a venue's listings. A few venues are often empty for good reason.
  const removed =
    !calendarSkipped && (total > 0 || venue.scrape_status === "no_events" || canBeEmpty(venue.id)) ? await removeUnconfirmed(supabase, venue.id, today, startedAt) : 0;

  await dropOldAmounts(supabase, venue.id, today);

  const status = total > 0 ? "extracted" : "no_events";
  const finishedAt = new Date().toISOString();
  await supabase
    .from("venues")
    .update({
      scrape_status: status,
      extracted_at: finishedAt,
      scraped_url: venue.website_url,
      scrape_provider: home.provider,
      scrape_error: null,
      scrape_fail_count: 0,
      sub_urls: subUrls,
    })
    .eq("id", venue.id);
  if (allVetted && total > 0) await recordVetting(supabase, venue.id, finishedAt);
  // Without this note the find-genres task judges the venue's shows.
  if (allJudged) await recordGenres(supabase, venue.id, finishedAt);
  // For the trial of "no proof, no listing" (proof.ts), and to replay a mistake on the real page.
  if (total > 0) await saveRead(supabase, venue.id, pagesRead, rawEvents);

  return { venueId: venue.id, name: venue.name, status, events: total, removed, provider: home.provider };
}

/**
 * Reads and parses one venue without changing it or its shows. Used to check a change to the
 * pipeline before it goes live.
 */
export async function previewVenue(venueId?: string) {
  const supabase = serviceClient();
  const openai = openaiClient();
  const today = nycToday();
  let query = supabase.from("venues").select("id, name, website_url").not("website_url", "is", null).limit(1);
  query = venueId ? query.eq("id", venueId) : query.eq("scrape_status", "extracted").order("extracted_at", { ascending: false });
  const { data, error } = await query;
  if (error) throw new Error(`Venue query failed: ${error.message}`);
  const venue = data?.[0] as { id: string; name: string; website_url: string } | undefined;
  if (!venue) throw new Error("No venue found");

  const began = Date.now();
  if (isOutdated(venue.id)) return { venue, today, outdated: true };
  const check = await cleanerFor(supabase, venue, today);
  const home = await getPageText(supabase, venue.website_url);
  const homeResult = await analyzeHomepage(openai, home.text, today);
  const homepageEvents = check(homeResult.events, home.text);
  const subUrls = readsOnePage(venue.id) ? [] : await calendarPages(homeResult.urls, home.text, venue.website_url, homepageEvents.length > 0);
  let rawEvents = homeResult.events;
  let calendar: ExtractedEvent[] = [];
  let droppedAsUngrounded = 0;
  const pagesRead: PageRead[] = [{ url: venue.website_url, text: home.text, about: home.about }];
  const readByFetch = new Set(home.provider === "fetch" ? [venue.website_url] : []);
  if (subUrls.length > 0) {
    const pages = await Promise.allSettled(subUrls.map((u) => getPageText(supabase, u)));
    pages.forEach((p, i) => {
      if (p.status === "fulfilled") pagesRead.push({ url: subUrls[i], text: p.value.text, about: p.value.about });
      if (p.status === "fulfilled" && p.value.provider === "fetch") readByFetch.add(subUrls[i]);
    });
    const text = pages
      .map((p, i) => (p.status === "fulfilled" ? `## Source: ${subUrls[i]}\n\n${p.value.text}` : ""))
      .filter(Boolean)
      .join("\n\n---\n\n");
    if (text) {
      const raw = await analyzeCalendar(openai, venue.name, text, today);
      rawEvents = [...rawEvents, ...raw];
      calendar = check(raw, text);
      droppedAsUngrounded = cleanEvents(raw, today).length - calendar.length;
    }
  }
  const second =
    homepageEvents.length + calendar.length === 0
      ? await rereadWithBrowser(supabase, openai, venue, subUrls, readByFetch, today, check)
      : null;
  if (second) pagesRead.push({ url: second.source, text: second.text });
  const shows = mergeShows([...homepageEvents, ...calendar, ...(second?.events ?? [])]);
  const reasons = await vetShows(openai, venue.name, shows as Candidate[], pagesRead.map((p) => p.text).join("\n"));
  const showTexts: PagesOfShows = new Map();
  const priced = await findPrices(openai, shows, pagesRead, Date.now() + 40_000, new Date(), showTexts);
  const genres = await findGenres(openai, venue.name, shows, pagesRead, new Map(), showTexts, Date.now() + 30_000);
  return {
    venue,
    today,
    provider: home.provider,
    pageChars: home.text.length,
    warning: home.warning ?? null,
    subUrls,
    homepageEvents,
    calendarEvents: calendar,
    secondLook: second?.events ?? null,
    // What the vetting step would hide, and why.
    hidden: [...reasons].flatMap(([event_name, reason]) => (reason ? [{ event_name, reason }] : [])),
    // Prices found beyond the calendar: on a show's own page or as the venue's usual price.
    pricesFromOtherPages: priced
      .filter(isSettled)
      .map(({ event_name, date, price_type, price_amount, price_confidence }) => ({ event_name, date, price_type, price_amount, price_confidence })),
    // The genre step's answers, without what is known about who plays.
    genres: Object.fromEntries(genres),
    // What the model copied from the page, to compare with the prices and genres kept above.
    quotes: rawEvents.map((e) => {
      const { event_name, price_text, genre_text, place_text, when_text } = e as Record<string, unknown>;
      return { event_name, price_text, genre_text, place_text, when_text };
    }),
    droppedAsUngrounded:
      droppedAsUngrounded + cleanEvents(homeResult.events, today).length - homepageEvents.length,
    seconds: Math.round((Date.now() - began) / 1000),
  };
}

async function recordFailure(supabase: SupabaseClient, venue: DueVenue, message: string) {
  const failCount = (venue.scrape_fail_count ?? 0) + 1;
  const update: Record<string, unknown> = { scrape_error: message.slice(0, 1000), scrape_fail_count: failCount };
  if (failCount >= FAIL_THRESHOLD) update.scrape_status = "failed";
  await supabase.from("venues").update(update).eq("id", venue.id);
}

/**
 * Global cleanup: removes future events that no scrape has confirmed in STALE_EVENT_DAYS.
 * It only runs while the pipeline is healthy, so an outage never empties the map on its own.
 * Past events are kept: the map never shows them, and deleting them would also delete their
 * view, click and vote history (event_analytics cascades on delete).
 */
export async function pruneEvents(supabase: SupabaseClient, now: Date) {
  const today = nycToday(now);

  const recent = new Date(now.getTime() - 48 * 3_600_000).toISOString();
  const { count: healthyVenues } = await supabase
    .from("venues")
    .select("id", { count: "exact", head: true })
    .gte("extracted_at", recent);

  let stale = 0;
  if ((healthyVenues ?? 0) > 0) {
    const cutoff = new Date(now.getTime() - STALE_EVENT_DAYS * 86_400_000).toISOString();
    const { data } = await supabase
      .from("events")
      .delete()
      .gte("date", today)
      .or(`parsed_at.is.null,parsed_at.lt."${cutoff}"`)
      .select("id");
    stale = data?.length ?? 0;
  }
  return { stale };
}

export type BatchOptions = {
  limit: number;
  concurrency: number;
  budgetMs: number;
  /** Scrape only this venue, even if it was scraped recently. */
  venueId?: string;
};

export async function runScrapeBatch({ limit, concurrency, budgetMs, venueId }: BatchOptions) {
  const began = Date.now();
  const now = new Date();
  const today = nycToday(now);
  const supabase = serviceClient();
  const openai = openaiClient();
  forgetRobots();

  const pruned = await pruneEvents(supabase, now);

  // Everything that is due, sorted here because the database can't tell music venues from bars.
  let query = supabase
    .from("venues")
    .select("id, name, address, website_url, scrape_status, scrape_fail_count, last_scraped_at, extracted_at")
    .not("website_url", "is", null)
    .not("website_url", "ilike", "%facebook.com%")
    .not("website_url", "ilike", "%instagram.com%")
    .order("last_scraped_at", { ascending: true, nullsFirst: true });
  // A named venue is scraped now, whether or not its turn has come.
  query = venueId ? query.eq("id", venueId) : query.or(
        `${dueVenuesFilter(now)},and(id.in.(${REREAD.join(",")}),last_scraped_at.lt."${RULES_SINCE}")`,
      );
  const due = await query;
  if (due.error) throw new Error(`Venue query failed: ${due.error.message}`);
  const byTurn = prioritizeVenues((due.data ?? []) as DueVenue[]);
  // New places go ahead of others, because until their first read they have no shows at all. Where the
  // map is emptiest goes ahead of the rest.
  const place = (v: DueVenue) =>
    v.last_scraped_at === null ? (isMusicVenue(v.name) || isQuietArea(v.address ?? null) ? 0 : 3) : isReread(v) ? 1 : isQuietArea(v.address ?? null) ? 2 : 4;
  const venues = [...byTurn].sort((a, b) => place(a) - place(b)).slice(0, limit);

  // Claim the batch first so an overlapping run picks different venues.
  if (venues.length > 0) {
    await supabase
      .from("venues")
      .update({ last_scraped_at: now.toISOString() })
      .in("id", venues.map((v) => v.id));
  }

  const results: VenueResult[] = [];
  const queue = [...venues];
  const worker = async () => {
    while (queue.length > 0 && Date.now() - began < budgetMs) {
      const venue = queue.shift()!;
      try {
        results.push(await withTimeout(processVenue(supabase, openai, venue, today), VENUE_TIMEOUT_MS, venue.name));
      } catch (err) {
        const message = (err as Error).message;
        // Out of Firecrawl allowance isn't a failure: the venue keeps its shows and status,
        // and comes up again in a day.
        const deferred = err instanceof FirecrawlBudgetError;
        const blocked = err instanceof RobotsBlockedError;
        if (blocked) {
          // Not a failure either: note why, and look again after the venue's usual wait.
          await supabase.from("venues").update({ scrape_error: message.slice(0, 1000) }).eq("id", venue.id);
        } else if (deferred) {
          await supabase
            .from("venues")
            // The note also replaces an old Apify error, which would make the venue due again at once.
            .update({ last_scraped_at: deferredScrapedAt(venue.scrape_status, now), scrape_error: message.slice(0, 1000) })
            .eq("id", venue.id);
        } else {
          await recordFailure(supabase, venue, message);
        }
        const status = blocked ? "blocked" : deferred ? "deferred" : "error";
        results.push({ venueId: venue.id, name: venue.name, status, events: 0, removed: 0, error: message });
      }
      await supabase.from("scrape_logs").insert({
        venue_id: venue.id,
        workflow: "venue_pipeline",
        status: results[results.length - 1].error ? "failure" : "success",
        error: results[results.length - 1].error ?? null,
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, venues.length) }, worker));

  // Venues claimed but not reached in time get their old timestamp back, so they stay first in line.
  for (const venue of queue) {
    await supabase.from("venues").update({ last_scraped_at: venue.last_scraped_at }).eq("id", venue.id);
  }

  // After the scrapes, so that a jam on a venue's own calendar is seen first.
  let jams: { saved: number; removed: number } | { error: string };
  try {
    jams = await saveJams(supabase, now, today);
  } catch (err) {
    jams = { error: (err as Error).message };
    console.warn(`[pipeline] jams failed: ${jams.error}`);
  }

  // Last, once every show of this batch is saved. Until then each date has its own details, which is as right.
  let recurring: Awaited<ReturnType<typeof foldRecurring>> | { error: string };
  try {
    recurring = await foldRecurring(supabase);
  } catch (err) {
    recurring = { error: (err as Error).message };
    console.warn(`[pipeline] ${recurring.error}`);
  }

  return {
    today,
    pruned,
    jams,
    recurring,
    picked: venues.length,
    processed: results.length,
    events: results.reduce((n, r) => n + r.events, 0),
    errors: results.filter((r) => r.status === "error").length,
    deferred: results.filter((r) => r.status === "deferred").length,
    blocked: results.filter((r) => r.status === "blocked").length,
    seconds: Math.round((Date.now() - began) / 1000),
    results,
  };
}
