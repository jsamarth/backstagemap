// Pure helpers for the scrape pipeline: dates, page-to-text conversion, prompts,
// tool schemas and event cleanup. No network or database access, so it is easy to test.
// Files under api/_lib are not deployed as functions (leading underscore).

import { z } from "zod";
import {
  belongsToShow,
  eventTypeFrom,
  genresIn,
  isForOtherDays,
  isNotAShow,
  minimumSpend,
  isWrongNight,
  weeklyDay,
  isSettled,
  priceFromQuote,
  quotable,
  quoteOnPage,
  setTimes,
  sureness,
  type Genre,
  type Price,
} from "./listingFacts.js";

export const NYC_TZ = "America/New_York";

/** Today's date in New York as YYYY-MM-DD. */
export function nycToday(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: NYC_TZ });
}

/** Adds whole days to a YYYY-MM-DD date without time zone drift. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// ── Refresh rules ──────────────────────────────────────────────────────────────

/** Days to wait before scraping a venue again, by its last outcome. */
export const REFRESH_DAYS = { active: 2, noEvents: 4, failed: 30 } as const;

/** Events further out than this are almost always wrong-year parses. */
export const MAX_DAYS_AHEAD = 120;

/** A future event not re-confirmed by a scrape within this many days is removed. */
export const STALE_EVENT_DAYS = 21;

/** Consecutive failures before a venue is marked failed. */
export const FAIL_THRESHOLD = 5;

export const waitDays = (status: string) =>
  status === "no_events" ? REFRESH_DAYS.noEvents : status === "failed" ? REFRESH_DAYS.failed : REFRESH_DAYS.active;

/**
 * The last_scraped_at to store for a venue skipped because Firecrawl's daily allowance was spent.
 * It makes the venue due again in one day instead of after its usual wait of up to 30.
 */
export function deferredScrapedAt(status: string, now: Date): string {
  return new Date(now.getTime() - (waitDays(status) - 1) * 86_400_000).toISOString();
}

/**
 * PostgREST `or` filter selecting venues that are due for a scrape:
 * active venues after 2 days, venues with no events after 4, failed venues after 30. Venues that failed
 * only because the old scraper (Apify) stopped working are due now.
 */
export function dueVenuesFilter(now: Date): string {
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
  const due = (iso: string) => `or(last_scraped_at.is.null,last_scraped_at.lt."${iso}")`;
  return [
    `and(scrape_status.in.(not_started,html_scraped,extracted),${due(ago(REFRESH_DAYS.active))})`,
    `and(scrape_status.eq.no_events,${due(ago(REFRESH_DAYS.noEvents))})`,
    `and(scrape_status.eq.failed,${due(ago(REFRESH_DAYS.failed))})`,
    "and(scrape_status.eq.failed,scrape_error.like.*Apify*)",
  ].join(",");
}

// ── Page to text ───────────────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "-",
  mdash: "-",
  hellip: "...",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

function absoluteUrl(href: string, baseUrl: string): string | null {
  try {
    const u = new URL(decodeEntities(href.trim()), baseUrl);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Converts HTML to readable text, keeping link targets so the model can find calendar pages. */
export function htmlToText(html: string, baseUrl: string): string {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|iframe|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<a\b[^>]*href\s*=\s*["'][^"']+\.(?:jpe?g|png|webp|gif|svg)(?:[?#][^"']*)?["'][^>]*>[\s\S]*?<\/a>/gi, " ")
    .replace(/<figcaption\b[^>]*>[\s\S]*?<\/figcaption>/gi, (caption) => /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}\b|\b(?:today|tonight|every [a-z]+day)\b/i.test(caption) ? caption : " ")
    .replace(/<head\b[\s\S]*?<\/head>/gi, (head) => {
      const title = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      return title ? `\n${title[1]}\n` : " ";
    });

  s = s.replace(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, inner: string) => {
    const text = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const url = absoluteUrl(href, baseUrl);
    if (!url) return ` ${text} `;
    return text ? ` ${text} (${url}) ` : ` (${url}) `;
  });

  s = s
    .replace(/<(br|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/?(p|div|section|article|header|footer|main|li|ul|ol|tr|table|h[1-6]|dt|dd|time|aside|nav)\b[^>]*>/gi, "\n")
    .replace(/<\/?(td|th)\b[^>]*>/gi, " | ")
    .replace(/<[^>]+>/g, " ");

  const lines: string[] = [];
  for (const raw of decodeEntities(s).split("\n")) {
    const line = raw.replace(/[ \t\f\v\r]+/g, " ").trim();
    if (line && line !== lines[lines.length - 1]) lines.push(line);
  }
  return lines.join("\n");
}

/** The sentence a page gives search engines about itself. Visitors don't see it, so htmlToText leaves it out. */
export function pageAbout(html: string): string {
  const tag = html.match(/<meta\b[^>]*\b(?:name|property)\s*=\s*["'](?:og:)?description["'][^>]*>/i)?.[0];
  const content = tag?.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  return decodeEntities(content?.[1] ?? content?.[2] ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
}

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

function textOf(v: JsonValue | undefined): string {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.map(textOf).filter(Boolean).join(", ");
  if (typeof v === "object") return textOf(v.name ?? v.price ?? v.url);
  return "";
}

/** "price: 20" from schema.org offers, "price: 15 to price: 30" for a range, or "" when none is given. */
function offerPrices(offers: JsonValue): string {
  const prices = (Array.isArray(offers) ? offers : [offers])
    .flatMap((o) => (o && typeof o === "object" && !Array.isArray(o) ? [o.price ?? o.lowPrice, o.highPrice] : []))
    .map((p) => parseFloat(textOf(p).replace(/[$,]/g, "")))
    .filter((n) => Number.isFinite(n) && n >= 0);
  if (prices.length === 0) return "";
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return low === high ? `price: ${low}` : `price: ${low} to price: ${high}`;
}

const UTC_STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|\+00:?00)$/;

/** "2026-12-27 19:00" in New York, from a UTC stamp such as "2026-12-28T00:00:00Z". */
function newYorkTime(stamp: string): string {
  return new Date(stamp).toLocaleString("sv-SE", { timeZone: NYC_TZ }).slice(0, 16);
}

/**
 * True when a page's stamps are really UTC. Some sites put a Z behind New York times, or behind a
 * bare date at midnight, and those must stay as they are. Many starts before 6 AM give UTC away,
 * as long as some start or end isn't exactly midnight.
 */
function areUtc(starts: string[], ends: string[]): boolean {
  const small = (s: string) => UTC_STAMP.test(s) && s.slice(11, 13) < "06";
  return (
    starts.length > 0 &&
    starts.filter(small).length >= starts.length / 4 &&
    [...starts, ...ends].some((s) => small(s) && s.slice(11, 16) !== "00:00")
  );
}

/** Pulls schema.org Event objects out of JSON-LD blocks, one compact line each. */
export function extractJsonLdEvents(html: string): string[] {
  const found: { start: string; end: string; before: string; after: string[] }[] = [];
  const blocks = html.matchAll(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  const visit = (node: JsonValue | undefined) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    const type = textOf(node["@type"]);
    if (/event/i.test(type) && node.name && node.startDate) {
      const after = [
        node.location ? `place: ${textOf(node.location)}` : "",
        node.performer ? `performer: ${textOf(node.performer)}` : "",
        node.offers ? offerPrices(node.offers) : "",
        node.url ? `url: ${textOf(node.url)}` : "",
      ].filter((part) => part && part !== "place: ");
      if (found.length < 200) {
        found.push({ before: `name: ${textOf(node.name)}`, start: textOf(node.startDate), end: textOf(node.endDate), after });
      }
    }
    for (const value of Object.values(node)) if (value && typeof value === "object") visit(value);
  };
  for (const block of blocks) {
    try {
      visit(JSON.parse(block[1].trim()) as JsonValue);
    } catch {
      // Ignore malformed JSON-LD.
    }
  }
  const utc = areUtc(found.map((e) => e.start), found.map((e) => e.end));
  const local = (s: string) => (utc && UTC_STAMP.test(s) ? newYorkTime(s) : s);
  return found.map((e) =>
    [e.before, `start: ${local(e.start)}`, e.end ? `end: ${local(e.end)}` : "", ...e.after].filter(Boolean).join(" | "),
  );
}

type DiceEvent = { name: string; start: string; end: string; place: string; artists: string };

/** Events in the data that DICE's calendar leaves in a Next.js page (SILO has one). Their times are UTC. */
export function extractDiceEvents(html: string): DiceEvent[] {
  const data = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!data?.includes("dice.fm")) return [];
  const events = new Map<string, DiceEvent>();
  const visit = (node: JsonValue) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    const start = textOf(node.date);
    if (node.name && node.perm_name && node.timezone === NYC_TZ && UTC_STAMP.test(start)) {
      const name = textOf(node.name);
      const event = { name, start, end: textOf(node.date_end), place: textOf(node.venue).trim(), artists: textOf(node.artists) };
      events.set(`${name}|${start}`, event);
      return;
    }
    Object.values(node).forEach(visit);
  };
  try {
    visit(JSON.parse(data) as JsonValue);
  } catch {
    // Ignore malformed page data.
  }
  return [...events.values()].slice(0, 200);
}

/**
 * Removes dates such as "Fri, Jan 1" that a page printed in UTC for a show on December 31. The
 * server writes them, and the visitor's browser corrects them, but the scraper only sees the first.
 */
function withoutUtcDays(text: string, events: DiceEvent[]): string {
  const day = (stamp: string, timeZone: string) =>
    new Date(stamp).toLocaleDateString("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" });
  const wrong = new Set(events.filter((e) => day(e.start, "UTC") !== day(e.start, NYC_TZ)).map((e) => day(e.start, "UTC")));
  return text
    .split("\n")
    .filter((line) => !wrong.has(line))
    .join("\n");
}

/** Text the model reads: structured event data first, then the visible page. */
export function pageToText(html: string, baseUrl: string): string {
  const dice = extractDiceEvents(html);
  const structured = [
    ...extractJsonLdEvents(html),
    ...dice.map((e) =>
      [
        `name: ${e.name}`,
        `start: ${newYorkTime(e.start)}`,
        UTC_STAMP.test(e.end) ? `end: ${newYorkTime(e.end)}` : "",
        e.place ? `place: ${e.place}` : "",
        e.artists ? `performer: ${e.artists}` : "",
      ]
        .filter(Boolean)
        .join(" | "),
    ),
  ];
  const text = withoutUtcDays(htmlToText(html, baseUrl), dice);
  return structured.length > 0
    ? `Structured event data found on this page:\n${structured.join("\n")}\n\n---\n\n${text}`
    : text;
}

// ── Viewcy calendars ───────────────────────────────────────────────────────────

const VIEWCY_TIME =
  /\b(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat),\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2})\s+(\d{4})\s+(\d{1,2}):(\d{2})(AM|PM)(?:\s*-\s*(\d{1,2}):(\d{2})(AM|PM))?/g;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const hour24 = (hour: string, half: string) => (Number(hour) % 12) + (half === "PM" ? 12 : 0);

/**
 * Viewcy's calendar widget (Barbès uses it) writes show times in the reader's time zone, and
 * Firecrawl's browser runs on UTC, so a 10 PM show reads as 3 AM the next day. This rewrites
 * those times in New York time.
 *
 * It only does so when many shows start between midnight and 6 AM, which gives UTC away. If
 * Firecrawl's browser ever runs on New York time, the times are already right and stay as they are.
 */
export function viewcyTimesToNewYork(text: string): string {
  if (!text.includes("viewcy.com/event")) return text;
  const starts = [...text.matchAll(VIEWCY_TIME)].map((m) => hour24(m[4], m[6]));
  if (starts.filter((h) => h < 6).length < starts.length / 4) return text;

  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: NYC_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const clock = new Intl.DateTimeFormat("en-US", { timeZone: NYC_TZ, hour: "numeric", minute: "2-digit" });
  return text.replace(VIEWCY_TIME, (_m, month, date, year, h1, m1, half1, h2, m2, half2) => {
    const utc = (h: string, m: string, half: string) =>
      new Date(Date.UTC(Number(year), MONTHS.indexOf(month), Number(date), hour24(h, half), Number(m)));
    const start = utc(h1, m1, half1);
    const from = `${day.format(start)} ${clock.format(start)}`;
    return h2 ? `${from} - ${clock.format(utc(h2, m2, half2))}` : from;
  });
}

const VIEWCY_SHOW =
  /\[\*\*(.+?)\*\*\]\(https:\/\/www\.viewcy\.com\/event\/[^)]*\)\s*([\s\S]*?)\s*\b((?:Sun|Mon|Tue|Wed|Thu|Fri|Sat),\s+[A-Z][a-z]{2}\s+\d{1,2},?\s+\d{4}\s+\d{1,2}:\d{2}\s?(?:AM|PM)(?:\s*-\s*\d{1,2}:\d{2}\s?(?:AM|PM))?)/g;
const VIEWCY_MAX_SHOWS = 40;

/**
 * Rewrites a Viewcy calendar as one short entry per show, date first. The widget prints each
 * date below a long description, right above the next show's title, and the model sometimes
 * gave a show its neighbour's date. Dropping the image links also fits more shows in.
 */
export function compactViewcy(text: string): string {
  const shows = [...text.matchAll(VIEWCY_SHOW)].slice(0, VIEWCY_MAX_SHOWS);
  if (shows.length === 0) return text;
  // Long descriptions get copied out in full, and the model then stops before the last shows.
  const shorten = (s: string) => (s.length > 160 ? `${s.slice(0, 160).replace(/\s+\S*$/, "")}…` : s);
  // Music times and prices tend to come at the end of a description.
  const notes = (s: string) =>
    s.length > 160 ? (s.slice(160).match(/[^.]*(?:\$\d|\b\d{1,2}(?::\d\d)?\s?[ap]m\b)[^.]*/gi) ?? []).join(". ").trim().slice(-200) : "";
  const intro = text.slice(0, shows[0].index).replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  const entries = shows.map(([, title, body, when]) => {
    const about = body.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
    const extra = notes(about);
    return `Date: ${when}\nShow: ${title}\nAbout: ${shorten(about)}${extra ? `\nTimes and prices: ${extra}` : ""}`;
  });
  return `${intro.trim()}\n\nUpcoming shows, each with its own date:\n\n${entries.join("\n\n")}`;
}

// ── Sub-page URLs ──────────────────────────────────────────────────────────────

function normalizeUrl(u: string): string {
  try {
    const parsed = new URL(u);
    return parsed.hostname.toLowerCase().replace(/^www\./, "") + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return u;
  }
}

/** Resolves model-suggested calendar links to absolute, unique URLs, excluding the page itself. */
// Pages the model sometimes picks that never list shows. Reading them can cost a Firecrawl call.
const NOT_CALENDAR_HOST = /(^|\.)(resy|opentable|instagram|facebook|substack|grubbio)\.com$/;
/** Removes generated image descriptions; markdown labels inside ordinary links still remain. */
export function stripImageCaptions(text: string): string {
  return text.replace(/!?\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
}

const NOT_CALENDAR_PATH =
  /\/(food-?menu|menu|store|shop|cart|faqs?|private-events?(-\d+)?|private-parties|contact(-\d+)?|gallery|about(-us)?|newsletter|venue-info|visit)\/?$/i;
const CALENDAR_PATH = /calendar|event|show|schedule|program|music|concert|line-?up|whats-on|ticket/i;

export function resolveSubUrls(rawUrls: string[], sourceUrl: string, max = 3): string[] {
  const sourceNorm = normalizeUrl(sourceUrl);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawUrls) {
    const url = absoluteUrl(raw, sourceUrl);
    if (!url) continue;
    const norm = normalizeUrl(url);
    if (norm === sourceNorm || seen.has(norm)) continue;
    seen.add(norm);
    const { hostname, pathname } = new URL(url);
    if (NOT_CALENDAR_HOST.test(hostname) || NOT_CALENDAR_PATH.test(pathname) ||
        /(?:^|[/_-])(?:private[-_ ]?(?:events?|dining|part(?:y|ies))|(?:events?[-_ ]and[-_ ]private)|gallery|photos?|weddings?|catering|event[-_ ]rentals?)(?:$|[/_-])/i.test(pathname)) continue;
    out.push(url);
  }
  // Pages that look like a calendar go first, because a second look only reads the first one.
  const rank = (u: string) => (CALENDAR_PATH.test(new URL(u).pathname) ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b)).slice(0, max);
}

/** A page's own name, such as "live-music" or "upcoming-events", that says it lists shows. */
const LISTS_SHOWS =
  /\b(?:events?|calendar|shows?|schedule|music|concerts?|gigs?|jazz|djs?|karaoke|performances?|line ?up|happenings?|programming|entertainment|nightlife|weekly|whats on)\b/i;
const LISTS_NO_SHOWS =
  /\b(?:private|part(?:y|ies)|catering|weddings?|corporate|book(?:ings?)?|rentals?|rent|request|inquir(?:y|ies)|host|past|archives?|gallery|photos?|menus?|policy|press|tickets? policy|showroom|space|spaces|plan(?:ning|ner)?)\b/i;

/** Pages on the same site, among these addresses, whose own name says they list shows. */
export function showListPages(urls: string[], sourceUrl: string): string[] {
  const host = (u: string) => new URL(u).hostname.toLowerCase().replace(/^www\./, "");
  const fits = urls.filter((u) => {
    if (!URL.canParse(u) || host(u) !== host(sourceUrl)) return false;
    const parts = new URL(u).pathname.split("/").filter(Boolean);
    const name = (parts[parts.length - 1] ?? "").replace(/[-_+]|%20/g, " ");
    // Deeper pages, and long names, are mostly about a single show or are blog posts.
    return parts.length > 0 && parts.length <= 2 && name.length <= 40 && !name.includes(".") && LISTS_SHOWS.test(name) && !LISTS_NO_SHOWS.test(name);
  });
  return resolveSubUrls(fits, sourceUrl);
}

/** The addresses in a page's text, as htmlToText writes them. */
export const linksIn = (text: string): string[] => [...text.matchAll(/\((https?:\/\/[^\s)]+)\)/g)].map((m) => m[1]);

/** The addresses in a sitemap. */
export const sitemapUrls = (xml: string): string[] =>
  [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi)].map((m) => decodeEntities(m[1]));

/** Elsewhere marks its DJ nights only as "club", and the model kept leaving those out as parties without music. */
export const spellOutClub = (text: string): string =>
  text.replace(/\bclub\b(?=[\s|\u2022-]*(?:full venue|the hall|zone one|(?:the )?rooftop|(?:the )?loft)\b)/gi, "DJ night");

// ── Prompts and tools ──────────────────────────────────────────────────────────

const yearRule = `
When a date has no year, use the current year if that month and day is on or after today; otherwise use next year. Always return dates as YYYY-MM-DD.
When the page gives only a weekday, such as "Mondays at 7 PM", use the next date on that weekday, never today's date by default. For "1st and 3rd Mondays", use the next dates that fit.
- when_text: copy the exact words from the page that say on which day this show is, such as "Fri, Jan 8", "Mondays" or "1st & 3rd Mondays of the month". Use null when the page doesn't say.
- When the page lists one show with a range of days, such as "Jan 12 - Jan 17", return one event dated the first of those days that is on or after today, and copy the whole range into when_text. Never leave such a show out, and never guess the days in between.`;

const classificationRules = `
Event type rules:
- If the name or description mentions "jam", "open jam" or "live jam", use "jam_session", never "live_band".
- Use "live_band" only when a specific band or artist plays a set.
- Use "open_mic" only when performers sign up to play short sets. Comedy, stand-up, poetry, spoken word and literary open mics are not music events: exclude them unless the event expressly features musical performances.
- Use "dj" only when a DJ is spinning or mixing. A calendar entry marked "club" at a music venue is a DJ night, so include it.
- Use "live_band" for karaoke.`;

const quoteRules = `
Price and genre rules:
- price_text: copy the exact words from the page that state this show's price or entry, such as "Free", "No cover", "$20", "$15 adv / $20 door", "price: 25" or "Buy tickets". Prefer words with an amount. Food, menu and drink prices are not the admission price. Copy the entire statement including any mandatory food/drink minimum or item minimum, even if admission is free. A statement that covers every show, such as "never a cover", counts. Use null when the page says nothing about the price. Never write a price the page doesn't show.
- genre_text: copy the exact words from the page that say what kind of music this show is, such as "jazz trio" or "house and techno". Use null when the page doesn't say. Never use what you know about the artist.
- If a show has several sets on one day, return one event for each start time, with the same name.`;

const placeRule = `
Place rule:
- place_text: copy the exact words from the page that say where this show is, such as the name of a venue, church or room next to it. Use null when the page doesn't say.`;

const groundingRule = `
CRITICAL: Only extract events that are explicitly listed in the text, with the name as written there. Ignore image alt text, gallery captions, past photos, descriptions of facilities, private-event packages and business hours. A date or weekly schedule must belong to this individual performance, not a neighboring event or the venue itself. Never invent, guess or fill in example events. A night that the text says repeats on a named weekday, such as "Live jazz every Sunday, 6 to 9 PM" or "DJs Fridays & Saturdays", counts as listed: return one event for each weekday it names. If the text lists neither dated events nor such nights, return an empty events array.`;

const musicOnlyRule = `
CRITICAL: Only extract MUSIC events. Exclude food and drink specials, happy hours without music, comedy, stand-up, theater, musicals and Broadway shows, spoken word, poetry, trivia, bingo, sports, film screenings, classes, family days, private events, and holidays and parties with no named music. Karaoke and DJ nights count as music. When unsure, exclude the event.`;

export function homepageSystemPrompt(today: string): string {
  return `Today is ${today} in New York City. Extract upcoming music events from this venue page AND identify links to its calendar, events or shows pages. Return empty arrays if none are found. Only include events on or after ${today}.${groundingRule}${yearRule}${musicOnlyRule}${classificationRules}${quoteRules}${placeRule}`;
}

export function subUrlsSystemPrompt(today: string, venueName: string): string {
  const oneVenue = `
CRITICAL: These pages are for the venue "${venueName}". Some calendars are shared by several venues and name the venue next to each show. On a shared calendar, only extract shows listed at "${venueName}" and leave out shows at any other venue. If the page names other venues and you can't tell which venue a show is at, leave it out.`;
  return `Today is ${today} in New York City. Extract all upcoming music events at "${venueName}" from these venue calendar pages. Return an empty array if none are found. Only include events on or after ${today}.${oneVenue}${groundingRule}${yearRule}${musicOnlyRule}${classificationRules}${quoteRules}${placeRule}`;
}

export const extractEventsTool = {
  type: "function" as const,
  function: {
    name: "extract_events",
    description: "Extract all upcoming music events from the venue page",
    parameters: {
      type: "object",
      required: ["events"],
      properties: {
        events: {
          type: "array",
          items: {
            type: "object",
            required: ["event_name", "date", "event_type", "price_text", "genre_text", "place_text", "when_text", "is_music_event"],
            properties: {
              event_name: { type: "string" },
              artist_name: { type: ["string", "null"] },
              date: { type: "string", description: "YYYY-MM-DD" },
              time_start: { type: ["string", "null"], description: "HH:MM 24-hour format" },
              time_end: { type: ["string", "null"], description: "HH:MM 24-hour format" },
              price_text: { type: ["string", "null"], description: "Exact words on the page that state the price, or null" },
              price_type: { type: ["string", "null"], enum: ["free", "cover", "ticketed", null] },
              price_amount: { type: ["number", "null"] },
              description: { type: ["string", "null"] },
              genre_text: { type: ["string", "null"], description: "Exact words on the page that name the kind of music, or null" },
              place_text: { type: ["string", "null"], description: "Exact words on the page that say where the show is, or null" },
              when_text: { type: ["string", "null"], description: "Exact words on the page that say on which day the show is, or null" },
              event_type: { type: "string", enum: ["live_band", "dj", "open_mic", "jam_session"] },
              is_music_event: {
                type: "boolean",
                description:
                  "True ONLY for a genuine music event (live band, DJ, music open mic, jam session, karaoke). False for food and drink specials, comedy, theater, musicals, trivia, film, spoken word or anything else.",
              },
            },
          },
        },
      },
    },
  },
};

export const identifyCalendarUrlsTool = {
  type: "function" as const,
  function: {
    name: "identify_calendar_urls",
    description:
      "Identify up to 5 links on the page that lead to calendar, events or shows pages. Skip menus, drinks, about, private events and anything not about music events.",
    parameters: {
      type: "object",
      required: ["urls"],
      properties: {
        urls: {
          type: "array",
          maxItems: 5,
          items: { type: "string", description: "Absolute or relative URL of a calendar, events or shows page" },
        },
      },
    },
  },
};

// ── Event cleanup ──────────────────────────────────────────────────────────────

const time = z
  .string()
  .regex(/^(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/)
  .transform((t) => {
    const [h, m] = t.split(":");
    return `${h.padStart(2, "0")}:${m}`;
  });

const ModelEventSchema = z.object({
  event_name: z.string().trim().min(1).max(200),
  artist_name: z.string().trim().max(200).nullish(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => { try { return addDays(s, 0) === s; } catch { return false; } }),
  time_start: time.nullish(),
  time_end: time.nullish(),
  price_text: z.string().nullish().catch(null),
  price_type: z.string().nullish().catch(null),
  price_amount: z.number().nullish().catch(null),
  genre_text: z.string().nullish().catch(null),
  place_text: z.string().nullish().catch(null),
  when_text: z.string().nullish().catch(null),
  description: z.string().max(1000).nullish(),
  event_type: z.enum(["live_band", "dj", "open_mic", "jam_session"]),
  is_music_event: z.boolean(),
});

type ModelEvent = z.infer<typeof ModelEventSchema>;

/** A show ready to save: its price, genres and type are backed by words on the page. */
export type ExtractedEvent = Omit<ModelEvent, "price_text" | "price_type" | "price_amount" | "genre_text" | "place_text" | "when_text"> & Price & {
  genres: Genre[];
  source_url_hint?: string;
  /** The page's own words for the kind of music. Not saved: genres.ts reads them. */
  genre_words?: string | null;
  /** Later sets of the same show that day, as HH:MM. */
  later_times: string[];
};

/** Two listings are the same show when the date and the normalized name match. */
export const showKey = (e: Pick<ExtractedEvent, "date" | "event_name">) => `${e.date}|${normalizeName(e.event_name)}`;

/** Orders prices by how much they tell: nothing, a kind without an amount, then a price by its confidence. */
export function priceRank(p: Price): number {
  if (!isSettled(p)) return p.price_type ? 1 : 0;
  return p.price_confidence === "high" ? 4 : p.price_confidence === "medium" ? 3 : 2;
}

/** Joins repeated listings of a show into one, keeping every set time and whatever either one knows. */
export function mergeShows(events: ExtractedEvent[]): ExtractedEvent[] {
  const shows = new Map<string, ExtractedEvent>();
  for (const e of events) {
    const first = shows.get(showKey(e));
    if (!first) {
      shows.set(showKey(e), e);
      continue;
    }
    const [time_start, ...later_times] = setTimes(first.time_start, ...first.later_times, e.time_start, ...e.later_times);
    const better = priceRank(e) > priceRank(first) ? e : first;
    shows.set(showKey(e), {
      ...first,
      artist_name: first.artist_name ?? e.artist_name,
      time_start: time_start ?? null,
      // With several sets, an end time belongs to only one of them.
      time_end: later_times.length > 0 ? null : (first.time_end ?? e.time_end),
      later_times,
      price_type: better.price_type,
      price_amount: better.price_amount,
      price_confidence: better.price_confidence,
      price_checked_at: better.price_checked_at,
      ...((first.minimum_spend_required || e.minimum_spend_required) ? { minimum_spend_required: true, minimum_spend_amount: first.minimum_spend_amount ?? e.minimum_spend_amount ?? null } : {}),
      genres: first.genres.length > 0 ? first.genres : e.genres,
      genre_words: first.genre_words ?? e.genre_words,
    });
  }
  return [...shows.values()];
}

export function normalizeName(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * True when the event's name (or its artist) can be found in the page text. Models
 * sometimes invent plausible events for pages with little content; this drops them.
 */
export function isGrounded(e: Pick<ExtractedEvent, "event_name" | "artist_name">, normalizedText: string): boolean {
  const haystack = ` ${normalizedText} `;
  for (const candidate of [e.event_name, e.artist_name]) {
    if (!candidate) continue;
    const name = normalizeName(candidate);
    if (name.length >= 3 && haystack.includes(` ${name} `)) return true;
    const words = name.split(" ").filter((w) => w.length >= 3);
    if (words.length >= 2 && words.filter((w) => haystack.includes(` ${w} `)).length / words.length >= 0.75) return true;
  }
  return false;
}

/** True when a page only names the act in captions of old photos, such as "Puss N Boots, 2009". `page` comes from quotable(). */
export function isOldPhoto(name: string, page: string, today: string): boolean {
  const mentions = page.split(quotable(name)).slice(1);
  return (
    mentions.length > 0 &&
    mentions.every((after) => {
      const year = after.match(/^,? \(?((?:19|20)\d\d)\b/)?.[1];
      return year !== undefined && year < today.slice(0, 4);
    })
  );
}

const WEEKDAY = /\b(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?s?\b/g;
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const ORDINAL = "1st|2nd|3rd|4th|first|second|third|fourth|last";
const MONTHLY = new RegExp(`\\b((?:${ORDINAL})(?:(?:\\s*(?:,|&|and|\\/)\\s*)+(?:${ORDINAL}))*)\\s+(?:sun|mon|tue|wed|thu|fri|sat)`);
const MONTH = /\b(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\b/;
const STARTING = /[,(]?\s*\b(?:starting|beginning|since)(?: on)? (jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:st|nd|rd|th)?\b\)?/;
/** How far ahead to list a night that repeats every month. */
const MONTHLY_DAYS_AHEAD = 35;

const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/** The weekdays named by "Wednesday - Saturday" or "Fridays & Saturdays", or null when they aren't one list. */
function weekdaysIn(text: string): number[] | null {
  const found = [...text.matchAll(WEEKDAY)];
  const days = new Set<number>();
  for (const [i, m] of found.entries()) {
    const day = WEEKDAYS.indexOf(m[1].slice(0, 3));
    if (i > 0) {
      const before = found[i - 1];
      const between = text.slice(before.index + before[0].length, m.index);
      // Only a space between days is the heading of a calendar, and other words may start another night.
      if (!/^\s*(?:(?:,\s*)?(?:&|and)|[,/+]|[-\u2013\u2014]|to|thru|through)\s*$/.test(between)) return null;
      if (/[-\u2013\u2014t]/.test(between)) {
        for (let d = WEEKDAYS.indexOf(before[1].slice(0, 3)); d !== day; d = (d + 1) % 7) days.add(d);
      }
    }
    days.add(day);
  }
  return [...days];
}

/**
 * The dates from today on that fit a repeating schedule: the next one for "Mondays", the next of each
 * for "Wednesday - Saturday", and those of the next five weeks for "1st & 3rd Mondays". Returns null
 * for anything else, such as "Mon, Jan 4".
 */
export function repeatingDates(when: string, today: string): string[] | null {
  const said = when.toLowerCase();
  // "Sundays from 5pm, starting December 6" is still every Sunday.
  const start = said.match(STARTING);
  if (start) {
    const month = MONTHS.findIndex((m) => m.toLowerCase().startsWith(start[1].slice(0, 3))) + 1;
    const day = `${String(month).padStart(2, "0")}-${start[2].padStart(2, "0")}`;
    // The page gives no year: on December 30, "January 17" is the one to come. One that hasn't started yet is left
    // to the date the model read.
    const year = Number(today.slice(0, 4));
    if ([year, year + 1].some((y) => `${y}-${day}` > today && `${y}-${day}` < addDays(today, 180))) return null;
  }
  const text = said.replace(STARTING, " ");
  const days = weekdaysIn(text);
  if (!days || days.length === 0 || MONTH.test(text)) return null;
  const next = Array.from({ length: MONTHLY_DAYS_AHEAD }, (_, i) => addDays(today, i)).filter((d) => days.includes(weekdayOf(d)));

  const monthly = text.match(MONTHLY)?.[1];
  if (monthly && days.length > 1) return null;
  if (monthly) {
    const which = (monthly.match(new RegExp(ORDINAL, "g")) ?? []).map((o) =>
      o === "last" ? "last" : ["1st", "2nd", "3rd", "4th"].indexOf(o) + 1 || ["first", "second", "third", "fourth"].indexOf(o) + 1,
    );
    return next.filter(
      (d) => which.includes(Math.ceil(Number(d.slice(8)) / 7)) || (which.includes("last") && addDays(d, 7).slice(5, 7) !== d.slice(5, 7)),
    );
  }
  // Other numbers than a time may be a date, such as "Mon 1/4".
  const noTimes = text.replace(/\b\d{1,2}(?::\d\d)?\s*(?:[ap]\.?m\b\.?)|\b\d{1,2}:\d\d\b/g, "");
  return /\d/.test(noTimes) ? null : next.slice(0, days.length);
}

/** The most nights in a row that count as one run. Longer ranges usually skip days without saying which. */
const MAX_RUN_NIGHTS = 7;
const MONTH_DAY = "(jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\\.? (\\d{1,2})(?:st|nd|rd|th)?";
const RUN = new RegExp(`^${MONTH_DAY} ?(?:-|to|through|thru) ?(?:${MONTH_DAY}|(\\d{1,2})(?:st|nd|rd|th)?)$`);

/**
 * Every night of a run such as "December 29 - January 3", when `date` is one of them. Of a longer
 * range, such as "Dec 28 - Feb 7", only the two days that it names. Returns null for anything else.
 */
export function runDates(when: string, date: string): string[] | null {
  const text = when
    .toLowerCase()
    .replace(/[\u2013\u2014]/g, "-")
    // Times first, so that "Jan 5 - 8 PM" is not a run.
    .replace(/\b\d{1,2}(?::\d\d)?\s*[ap]\.?m\b\.?|\b\d{1,2}:\d\d\b/g, " | ")
    .replace(WEEKDAY, " ")
    .replace(/\b20\d\d\b/g, " ")
    .replace(/,/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/ ?\|(?: (?:&|and|\/)? ?\|)*$/, "")
    .trim();
  const m = text.match(RUN);
  if (!m) return null;
  const monthOf = (name: string) => MONTHS.findIndex((month) => month.toLowerCase().startsWith(name.slice(0, 3))) + 1;
  const first = [monthOf(m[1]), Number(m[2])];
  const final = m[3] ? [monthOf(m[3]), Number(m[4])] : [first[0], Number(m[5])];
  const iso = (year: number, [month, day]: number[]) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const overNewYear = final[0] < first[0] ? 1 : 0;
  const year = Number(date.slice(0, 4));
  for (const y of [year, year - 1]) {
    const from = iso(y, first);
    const to = iso(y + overNewYear, final);
    if (addDays(from, 0) !== from || addDays(to, 0) !== to || date < from || date > to) continue;
    const nights = Array.from({ length: MAX_RUN_NIGHTS }, (_, i) => addDays(from, i)).filter((d) => d <= to);
    return nights[nights.length - 1] === to ? nights : [from, to];
  }
  return null;
}

/** True when the page writes this date out, in words or numbers. `text` comes from normalizeName(). */
function isWrittenOut(date: string, text: string): boolean {
  const [year, month, day] = date.split("-").map(Number);
  const name = MONTHS[month - 1].toLowerCase();
  return new RegExp(
    `\\b(?:${name}[a-z]* 0?${day}(?:st|nd|rd|th)?|0?${day}(?:st|nd|rd|th)? (?:of )?${name}[a-z]*|0?${month} 0?${day}|${year} 0?${month} 0?${day})\\b`,
  ).test(text);
}

/** True when a range such as "Jan 8 - Jan 9" is one party that ends after midnight, not two nights. */
function isOneNight(run: string[], e: Pick<ExtractedEvent, "event_name" | "time_start" | "time_end" | "event_type">): boolean {
  if (run.length !== 2 || addDays(run[0], 1) !== run[1]) return false;
  const endsNextDay = !!e.time_start && !!e.time_end && e.time_start >= "17:00" && e.time_end < e.time_start;
  return endsNextDay || e.event_type === "dj" || (e.time_start ?? "") >= "21:00" || /\bnye\b|\bnew year['\u2019]?s eve\b/i.test(e.event_name);
}

/** Text immediately following a named listing, stopping at another extracted title or business hours. */
type ListingContext = { after: string; before: string; nextTitle: boolean };
function listingContexts(name: string, names: string[], source: string): ListingContext[] {
  const lower = source.toLowerCase();
  const title = name.toLowerCase();
  if (!title) return [];
  const others = [...new Set(names.map((n) => n.toLowerCase()))].filter((n) => n.length >= 3 && n !== title && !title.includes(n) && !n.includes(title));
  const snippets: ListingContext[] = [];
  for (let i = lower.indexOf(title); i >= 0; i = lower.indexOf(title, i + title.length)) {
    const from = i + title.length;
    let end = Math.min(source.length, from + 300);
    let nextTitle = false;
    for (const other of others) {
      const next = lower.indexOf(other, from);
      if (next >= 0 && next < end) { end = next; nextTitle = true; }
    }
    const after = source.slice(from, end).split(/\n\s*(?:## Source:|---|hours\b|opening hours\b|business hours\b|contact us\b|location\b|host your (?:public|private) event\b)/i)[0];
    // A calendar often places the date heading immediately before the title, rather than after it.
    // Read only the adjacent heading (not arbitrary preceding description or another event).
    const previousLines = source.slice(Math.max(0, i - 150), i).trimEnd().split(/\n/);
    const before = previousLines[previousLines.length - 1] ?? "";
    snippets.push({ after, before, nextTitle });

  }
  return snippets;
}

export function eventContext(name: string, names: string[], source: string): string[] {
  return listingContexts(name, names, source).map((c) => c.after);
}

// An explicit weekday + calendar date after a title is stronger evidence than a weekday copied
// from another event. Never extend beyond the explicitly listed occurrence.
function explicitDatesNearTitle(contexts: ListingContext[], today: string): { dates: string[]; seen: boolean } {
  const dates = new Set<string>();
  let seen = false;
  const exact = /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*,?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\b/gi;
  // Only accept a date adjacent to the title. A show description or time followed by another
  // date is not evidence of this show's day. Formatting and a title's own hyperlink are safe.
  const decoration = (s: string) => s.replace(/\(https?:\/\/[^)]*\)/gi, "").replace(/\b(?:weekly|monthly|recurring)\b/gi, "").replace(/[\s#*|:()[\]\-–—.,]/g, "") === "";
  const adjacent = (text: string, before: boolean) => {
    const match = [...text.slice(0, 100).matchAll(exact)][0];
    if (!match) return null;
    const prefix = text.slice(0, match.index);
    const suffix = text.slice(match.index + match[0].length);
    return decoration(prefix) && (!before || decoration(suffix)) ? { match, suffix } : null;
  };
  for (const { before, after, nextTitle } of contexts) {
    const heading = adjacent(before, true);
    const following = adjacent(after, false);
    // A bare date between two titles with a date heading already above ours likely heads
    // the next title. Do not use it to rewrite the earlier show's verified heading.
    const matches = [
      ...(heading ? [heading.match] : []),
      ...(following && !(heading && nextTitle && decoration(following.suffix)) ? [following.match] : []),
    ];
    for (const m of matches) {
      seen = true;
      const month = MONTHS.findIndex((n) => n.toLowerCase().startsWith(m[2].toLowerCase())) + 1;
      const day = m[3], year = m[4];
      const guessedYear = Number(today.slice(0, 4));
      const iso = (y: number) => `${y}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`;
      let date = iso(year ? Number(year) : guessedYear);
      if (!year && date < today) {
        const next = iso(guessedYear + 1);
        if (next <= addDays(today, MAX_DAYS_AHEAD)) date = next;
      }
      const valid = month > 0 && addDays(date, 0) === date;
      if (!valid || weekdayOf(date) !== WEEKDAYS.indexOf(m[1].toLowerCase())) continue;
      if (date >= today && date <= addDays(today, MAX_DAYS_AHEAD)) dates.add(date);
    }
  }
  return { dates: [...dates].sort(), seen };
}

const DAY_HEADING = /^[\s#*|_:-]*((?:sun|mon|tues|wednes|thurs|fri|satur)days?)[\s#*|_:-]*$/i;
const WEEKLY = /\bevery (?:sun|mon|tues|wednes|thurs|fri|satur)day\b|\b(?:sun|mon|tues|wednes|thurs|fri|satur)days\b/gi;

const DAY_WORD = "(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*";
/** Words that make it less than every week. "Every Friday starting at 8pm" and "until 2am" only give the time. */
const NOT_EVERY_WEEK = new RegExp(
  `\\b(?:${ORDINAL}|select|some|other|alternate)\\s+${DAY_WORD}\\b|\\bof (?:the|each|every) month\\b|\\bexcept\\b|\\b(?:starting|beginning|since|from|until|till|through)\\s+(?:on\\s+)?(?:${DAY_WORD},?\\s+)?(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\b|\\d{1,2}[/.]\\d{1,2}\\b)`,
  "i",
);

/**
 * The weekday that a page puts right beside a name, as a heading above it or in words such as "every
 * Friday" after it. Null when it gives none, or more than one. Used when the model quotes no day:
 * a free "Sunset Jazz ... every Friday at 8pm" was listed on a Wednesday.
 */
function dayBesideTitle(contexts: ListingContext[]): string | null {
  const days = new Set<string>();
  for (const { before, after } of contexts) {
    const heading = before.match(DAY_HEADING)?.[1];
    const near = after.slice(0, 160);
    const found = heading ? [] : [...near.matchAll(WEEKLY)];
    // "1st & 3rd Mondays", "select Fridays" and "Sundays, starting January 17" are not every week.
    if (found.some((m) => NOT_EVERY_WEEK.test(near.slice(Math.max(0, m.index - 30), m.index + m[0].length + 50)))) return null;
    const said = heading ? [heading] : found.map((m) => m[0]);
    for (const d of said) days.add(d.toLowerCase().replace(/^every /, "").replace(/s$/, ""));
  }
  return days.size === 1 ? [...days][0] : null;
}

/**
 * The dates to list a show on. The model sometimes makes one up for a weekly night: a bar that
 * wrote "Monday: Old-Thyme Jam" got it on the Saturday we read the page. When the page never
 * writes the model's date, the weekday that it does write decides.
 */
function datesFor(e: Pick<ExtractedEvent, "event_name" | "date" | "time_start" | "time_end" | "event_type">, when: string | null, today: string, source: string | null): string[] {
  // "Latin Wednesdays" is never on a Monday, whatever else the page says.
  const named = weeklyDay(e.event_name);
  if (named && isWrongNight(e.event_name, e.date)) return repeatingDates(named, today) ?? [e.date];
  const run = when ? runDates(when, e.date) : null;
  if (run) return isOneNight(run, e) ? run.slice(0, 1) : run;
  // A set after midnight can carry the next day's date.
  const night = e.time_start && e.time_start < "05:00" ? addDays(e.date, -1) : e.date;
  // The page may write the model's date for something else, such as New Year's Eve, but "Sundays" is never a Thursday.
  const isOtherDay = !!when && when.search(WEEKLY) >= 0 && !(weekdaysIn(when.toLowerCase()) ?? [weekdayOf(night)]).includes(weekdayOf(night));
  const dates = when && source !== null && (isOtherDay || !isWrittenOut(e.date, source)) ? repeatingDates(when, today) : null;
  if (!dates || dates.length === 0) return [e.date];
  return dates.length === 1 && weekdayOf(night) === weekdayOf(dates[0]) && !MONTHLY.test(when!.toLowerCase()) ? [e.date] : dates;
}

/** A name that says only that there is music, such as "Live Music" or "DJs". */
const NAMELESS = /^\W*(?:(?:live )?(?:music|jazz|blues|bands?|piano|djs?|entertainment)|karaoke)(?: (?:nights?|sets?|(?:\w+ )?(?:days|nights) (?:a|per) week))?\W*$/i;
const SAYS_WHEN = /\d|\b(?:tonight|today|tomorrow|daily|nightly|every (?:day|night)|all week)\b/;
const NIGHTS_A_WEEK = /\b(?:two|three|four|five|six|[2-6]) (?:days|nights) (?:a|per) week\b/;

const FULL_DATE = /\b(?:(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]* \d{1,2}|20\d\d \d\d \d\d)\b/;

/** How near to a show's name a weekday counts as said of it. */
const NEAR_NAME_CHARS = 250;

const NAMES_MUSIC = /\b(?:live|music|jazz|blues|bands?|piano|djs?|dj s|entertainment|karaoke)\b/;

/** True when these words stand near a mention of music somewhere on the page. Opening hours name every weekday too. */
function isNearMusic(words: RegExp, source: string): boolean {
  return [...source.matchAll(words)].some((m) => NAMES_MUSIC.test(source.slice(Math.max(0, m.index - 100), m.index + m[0].length + 100)));
}

/**
 * True when no words on the page put a show on this date. From "Live music five days a week" the model
 * made a show on whichever day we read the page, and from a list of concert series one date for each.
 * `source` comes from normalizeName().
 */
function isGuessedDay(name: string, date: string, when: string | null, source: string): boolean {
  if (isWrittenOut(date, source)) return false;
  const nameless = NAMELESS.test(name);
  const said = (when ?? "").toLowerCase().replace(NIGHTS_A_WEEK, "");
  // From "Mon-Thu: 5:30pm-10pm" under a restaurant's hours the model made live jazz on each of those days.
  const words = normalizeName(when ?? "");
  if (nameless && said.search(WEEKDAY) >= 0 && source.includes(words) && !isNearMusic(new RegExp(words, "g"), source)) return true;
  if (said.search(WEEKDAY) >= 0 || MONTH.test(said) || SAYS_WHEN.test(said)) return false;
  // Words such as "New Year's Eve" can give the day of a show that has a name.
  if (when && !nameless) return false;
  if (nameless && NIGHTS_A_WEEK.test(source)) return true;
  const named = [...source.matchAll(WEEKDAY)].filter((m) => WEEKDAYS.indexOf(m[1].slice(0, 3)) === weekdayOf(date));
  // For a show with a name, the weekday must stand near it. Opening hours name every weekday too, and "Soul to
  // Soul sessions" with no day at all got the Saturday from them.
  const title = normalizeName(name);
  const isNearName = (at: number) => !source.includes(title) || source.slice(Math.max(0, at - NEAR_NAME_CHARS), at + NEAR_NAME_CHARS).includes(title);
  if (named.some((m) => (nameless ? isNearMusic(new RegExp(`\\b${m[0]}\\b`, "g"), source) : isNearName(m.index)))) return false;
  if (/\b(?:tonight|daily|nightly|every (?:day|night)|(?:7|seven) (?:days|nights))\b/.test(source)) return false;
  // The squares of a calendar hold only the day, but a page that writes dates out would do so for this one.
  return FULL_DATE.test(source) || !new RegExp(`\\b0?${Number(date.slice(8))}(?:st|nd|rd|th)?\\b`).test(source);
}

/** True for a daytime start with an end more than 12 hours later. */
function isOpeningHours(start?: string | null, end?: string | null): boolean {
  if (!start || !end || start < "06:00" || start >= "17:00") return false;
  const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return (minutes(end) - minutes(start) + 1440) % 1440 > 12 * 60;
}

const PRIVATE_ROOMS = /\bprivate (?:karaoke )?(?:rooms?|suites?)\b|\broom (?:rates?|packages?)\b|\b(?:reserve|book) (?:your|a) room\b/i;

/** Karaoke by the room, open nearly every day, is something to book, not a night to go to. */
function withoutRoomKaraoke(shows: ExtractedEvent[], source: string): ExtractedEvent[] {
  const isPlain = (e: ExtractedEvent) => /^\W*(?:private )?karaoke(?: rooms?| nights?)?\W*$/i.test(e.event_name);
  const days = new Set(shows.filter(isPlain).map((e) => weekdayOf(e.date)));
  return days.size >= 5 && PRIVATE_ROOMS.test(source) ? shows.filter((e) => !isPlain(e)) : shows;
}

/** What we know about a venue that its page doesn't make clear. */
export type VenueCheck = {
  /** False for a show that the venue's calendar lists at another place. */
  isHere?: (e: { event_name: string; place: string | null }) => boolean;
  /** The days of a repeating night, such as "1st & 3rd Mondays" or "Fridays | Saturdays", when we know them, and the name to list it under. */
  scheduleOf?: (eventName: string) => { when: string; as?: string } | null;
};

/**
 * Keeps valid music events dated from today to MAX_DAYS_AHEAD days out, one per date and
 * normalized name, with later sets kept as extra times. When the source text is given, events
 * not found in it are dropped. Prices and genres need a quote from it, so without it both stay empty.
 */
export function cleanEvents(
  raw: unknown[],
  today: string,
  sourceText?: string,
  { isHere, scheduleOf }: VenueCheck = {},
): ExtractedEvent[] {
  if (sourceText !== undefined) sourceText = stripImageCaptions(sourceText);
  const last = addDays(today, MAX_DAYS_AHEAD);
  const normalizedSource = sourceText === undefined ? null : normalizeName(sourceText);
  const page = quotable(sourceText ?? "");
  const out: ExtractedEvent[] = [];
  const names = raw.map((item) => String((item as { event_name?: unknown } | null)?.event_name ?? ""));
  for (const item of raw) {
    const parsed = ModelEventSchema.safeParse(item);
    if (!parsed.success) continue;
    const { price_text, price_type, price_amount, genre_text, place_text, when_text, ...e } = parsed.data;
    if (!e.is_music_event || isNotAShow(e.event_name)) continue;
    // A radio station's round-the-clock program, not something to go to.
    if (e.time_start === "00:00" && e.time_end === "00:00") continue;
    // A show whose page gives no time often comes back as midnight. No time is better than a wrong one.
    if (e.time_start === "00:00" && !/\b(?:midnight|12(?::00)? ?a\.?m)\b/i.test(`${e.event_name} ${quoteOnPage(when_text, page) ?? ""}`)) e.time_start = null;
    const schedule = scheduleOf?.(e.event_name);
    const quotedWhen = quoteOnPage(when_text, page);
    const listing = sourceText === undefined ? [] : listingContexts(e.event_name, names, sourceText);
    const contexts = listing.map((c) => c.after);
    const localDates = explicitDatesNearTitle(listing, today);
    const when = quotedWhen ?? (localDates.seen ? null : dayBesideTitle(listing));
    // Noon to 3 AM is when the bar is open, not when the band plays.
    if (isOpeningHours(e.time_start, e.time_end)) e.time_start = e.time_end = null;
    // A real range has its own expansion rule. Otherwise correct a wrong model date from a unique,
    // explicit weekday/date on the same listing, and drop an ambiguous date rather than guessing.
    const range = when ? runDates(when, e.date) : null;
    const namedWeekly = weeklyDay(e.event_name);
    if (!schedule && !range && !namedWeekly && localDates.seen && localDates.dates.length === 0) continue;
    const ownDates = !schedule && !range && !namedWeekly && localDates.dates.length ? localDates.dates : null;
    const dates = schedule?.when.split("|").flatMap((when) => repeatingDates(when, today) ?? []) ??
      (ownDates ? (ownDates.includes(e.date) ? [e.date] : ownDates.length === 1 ? ownDates : []) : datesFor(e, when, today, normalizedSource));
    if (normalizedSource !== null && !isGrounded(e, normalizedSource)) continue;
    if (isOldPhoto(e.event_name, page, today)) continue;
    if (!schedule && !ownDates && normalizedSource !== null && isGuessedDay(e.event_name, e.date, when, normalizedSource)) continue;
    if (isHere && !isHere({ event_name: e.event_name, place: quoteOnPage(place_text, page) })) continue;
    const quote = quoteOnPage(price_text, page);
    // If the model copied only “Free entry”, the adjacent minimum still belongs to this listing.
    // Only inspect local spans; never take a neighboring event's minimum as this show's price.
    const ownMinimums = contexts.map(minimumSpend).filter((m) => m.minimum_spend_required);
    const localMinimum = ownMinimums.length && ownMinimums.every((m) => m.minimum_spend_amount === ownMinimums[0].minimum_spend_amount) ? ownMinimums[0] : null;
    // These statuses apply only when directly alongside the title (not a venue-wide policy).
    if (contexts.length && contexts.every((s) => /^\s*(?:[|:–-]\s*)?(?:event\s+)?(?:cancelled|canceled|postponed)\b/i.test(s))) continue;
    const genre_words = quoteOnPage(genre_text, page);
    for (const date of dates) {
      if (date < today || date > last || isWrongNight(e.event_name, date)) continue;
      const isOwn = quote !== null && belongsToShow(quote, e.event_name, names, page);
      const price = priceFromQuote(quote && !isOwn && isForOtherDays(quote, date, page) ? null : quote, { type: price_type, amount: price_amount });
      if (localMinimum && !price.minimum_spend_required) Object.assign(price, localMinimum);
      if (quote && isSettled(price)) {
        price.price_confidence = sureness(price, date, isOwn);
      }
      out.push({
        ...e,
        event_name: schedule?.as ?? e.event_name,
        date,
        event_type: eventTypeFrom(e.event_type, e.event_name, e.description),
        ...price,
        genres: genresIn(e.event_name, e.artist_name, genre_words),
        genre_words,
        later_times: [],
      });
    }
  }
  return withoutRoomKaraoke(mergeShows(out), sourceText ?? "");
}
