// Finds a show's price beyond the calendar. Most venues leave prices off the calendar and put
// them on each show's own page, or state one door price for every show on an info page.
//
// Only pages on the venue's own site are read, with a plain fetch that costs nothing. Ticket
// sellers are left alone. Everything here is pure, so it is easy to test; pipeline.ts does the
// reading and asks the model.

import { isSettled, minimumSpend, priceFromQuote, quotable, quoteOnPage, sureness, type Price } from "./listingFacts.js";
import { eventContext, isGrounded, normalizeName, priceRank, showKey, type ExtractedEvent } from "./scrapeRules.js";

export type PageRead = { url: string; text: string; /** From pageAbout(). */ about?: string };

/** Show pages opened per venue in one scrape. The rest get their turn in the next ones. */
const MAX_SHOW_PAGES = 12;
const MAX_INFO_PAGES = 2;
/** A price found on another page is kept this long before that page is opened again. */
const KEEP_PRICE_DAYS = 6;
/** Prices found before this moment could be a VIP seat's or a price without its fees, so they are looked up again. */
export const PRICES_SINCE = "2026-12-27T14:20:00.000Z";

// ── Which pages to open ────────────────────────────────────────────────────────

const TICKET_SELLER =
  /(^|\.)(ticketmaster|livenation|ticketweb|axs|eventbrite|dice|seetickets|tixr|resy|opentable|exploretock|ra|residentadvisor|shotgun|posh|partiful|etix|showclix|viewcy|kydlabs)\.[a-z.]+$/;
const INFO_PATH = /\/[^/]*(faq|about|visit|info|reservation|ticket|admission|cover|policies)[^/]*\/?$/i;
const NOT_A_PAGE = /\.(jpe?g|png|gif|webp|svg|pdf|ics|mp[34])$|\/(cart|checkout|login|account|feed)(\/|$)/i;

const site = (url: string) => new URL(url).hostname.toLowerCase().split(".").slice(-2).join(".");

/** Whether a page is on the venue's own site, going by the pages already read there. */
export function onOwnSite(url: string, pages: PageRead[]): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return !TICKET_SELLER.test(host) && pages.some((p) => site(p.url) === site(url));
  } catch {
    return false;
  }
}

const samePage = (a: string, b: string) => {
  const plain = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, "").replace(/#.*$/, "").replace(/\/+$/, "");
  return plain(a) === plain(b);
};

type Link = { url: string; label: string; at: number };

/** Links in page text: "label (url)" from a plain fetch, "[label](url)" from Firecrawl, "url: ..." from event data. */
function linksIn(text: string): Link[] {
  const links: Link[] = [];
  let end = 0;
  for (const m of text.matchAll(/\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)|\burl: (https?:\/\/\S+)/g)) {
    const label = text.slice(Math.max(end, m.index - 300), m.index).split("\n").pop() ?? "";
    links.push({ url: (m[1] ?? m[2]).replace(/#.*$/, ""), label: normalizeName(label), at: m.index });
    end = m.index + m[0].length;
  }
  return links;
}

/**
 * The show's own page for each show that has one, by showKey. A link counts when its label names
 * the show, or when it is the first one below the show's name and above the next show's.
 */
export function showPages(events: ExtractedEvent[], pages: PageRead[]): Map<string, string> {
  const found = new Map<string, string>();
  const names = [...new Set(events.map((e) => normalizeName(e.event_name)))].filter((n) => n.length >= 3);
  for (const page of pages) {
    const links = linksIn(page.text).filter(
      ({ url }) =>
        onOwnSite(url, pages) &&
        !pages.some((p) => samePage(p.url, url)) &&
        !NOT_A_PAGE.test(new URL(url).pathname) &&
        new URL(url).pathname !== "/",
    );
    const lower = page.text.toLowerCase();
    for (const e of events) {
      if (found.has(showKey(e))) continue;
      const name = normalizeName(e.event_name);
      const labelled = links.filter((l) => name.length >= 3 && ` ${l.label} `.includes(` ${name} `));
      // A show that repeats has one link per night. Only the date in the address tells them apart.
      const link = labelled.find((l) => l.url.includes(e.date)) ?? labelled[0] ?? nextLink(e, name);
      if (link) found.set(showKey(e), link.url);
    }

    function nextLink(e: ExtractedEvent, name: string): Link | undefined {
      const start = lower.indexOf(e.event_name.toLowerCase());
      if (start < 0) return undefined;
      const from = start + e.event_name.length;
      const link = links.find((l) => l.at >= from && l.at - from < 800);
      if (!link) return undefined;
      const between = ` ${normalizeName(page.text.slice(from, link.at))} `;
      return names.some((n) => n !== name && between.includes(` ${n} `)) ? undefined : link;
    }
  }
  // A link that belongs to several different shows is a menu or a "Reserve" button.
  const owners = new Map<string, Set<string>>();
  for (const e of events) {
    const url = found.get(showKey(e));
    if (url) owners.set(url, (owners.get(url) ?? new Set()).add(normalizeName(e.event_name)));
  }
  for (const [key, url] of found) if (owners.get(url)!.size > 1) found.delete(key);
  return found;
}

const NOT_AN_ACTS_SITE =
  /(^|\.)(instagram|facebook|fb|twitter|x|threads|tiktok|youtube|youtu|spotify|soundcloud|bandcamp|apple|linktr|google|goo|bit|wikipedia|patreon|venmo)\.[a-z.]+$/;
const SITE_LABEL = /^(?:artist |band |official )?(?:web ?site|site)$/;

/** Whether an address can be an act's own website: not the venue's, a ticket seller's or a social network's. */
export function canBeActsSite(url: string, pages: PageRead[]): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return /\.[a-z]{2,}$/.test(host) && !onOwnSite(url, pages) && !TICKET_SELLER.test(host) && !NOT_AN_ACTS_SITE.test(host);
  } catch {
    return false;
  }
}

/**
 * The act's own website for each show whose listing links to one, by showKey. The link must be on
 * the show's name, or say "website" below that name and above the next show's.
 */
export function actSites(events: ExtractedEvent[], pages: PageRead[]): Map<string, string> {
  const found = new Map<string, string>();
  const names = [...new Set(events.map((e) => e.event_name.toLowerCase()))].filter((n) => n.length >= 3);
  for (const page of pages) {
    const links = linksIn(page.text).filter(({ url }) => canBeActsSite(url, pages));
    const lower = page.text.toLowerCase();
    for (const e of events) {
      const name = e.event_name.toLowerCase();
      if (found.has(showKey(e)) || name.length < 3) continue;
      const at = lower.indexOf(name);
      const link =
        links.find((l) => l.label === normalizeName(name)) ??
        links.find(
          (l) =>
            at >= 0 && l.at > at && l.at - at < 800 && SITE_LABEL.test(l.label) &&
            !names.some((n) => !name.includes(n) && lower.slice(at + name.length, l.at).includes(n)),
        );
      if (link) found.set(showKey(e), link.url);
    }
  }
  return found;
}

/**
 * Shows with a ticket seller's link below their name and above the next show's. A door price for
 * every show may not hold for them.
 */
export function soldElsewhere(events: ExtractedEvent[], pages: PageRead[]): Set<string> {
  const sold = new Set<string>();
  const names = [...new Set(events.map((e) => e.event_name.toLowerCase()))].filter((n) => n.length >= 3);
  for (const page of pages) {
    const lower = page.text.toLowerCase();
    const sellers = linksIn(page.text).filter(({ url }) => {
      try {
        return TICKET_SELLER.test(new URL(url).hostname.toLowerCase());
      } catch {
        return false;
      }
    });
    for (const e of events) {
      const name = e.event_name.toLowerCase();
      for (let at = lower.indexOf(name); at >= 0; at = lower.indexOf(name, at + name.length)) {
        const from = at + name.length;
        const link = sellers.find((l) => l.at >= from && l.at - from < 1500);
        if (!link) continue;
        const between = lower.slice(from, link.at);
        if (!names.some((n) => !name.includes(n) && between.includes(n))) sold.add(showKey(e));
      }
    }
  }
  return sold;
}

/** Pages where a venue tends to state its usual door price. */
export function infoPages(pages: PageRead[]): string[] {
  const urls: string[] = [];
  // On a site shared by several venues, only this venue's section speaks for it.
  const section = new URL(pages[0].url).pathname.replace(/\/+$/, "").toLowerCase();
  for (const { url } of pages.flatMap((p) => linksIn(p.text))) {
    if (!onOwnSite(url, pages) || !INFO_PATH.test(new URL(url).pathname) || NOT_A_PAGE.test(new URL(url).pathname)) continue;
    if (!new URL(url).pathname.toLowerCase().startsWith(`${section}/`)) continue;
    // A page two levels down, such as /events/ticket-to-ride, is a show.
    if (/\/(events?|shows?|calendar)\//i.test(new URL(url).pathname)) continue;
    if (![...urls, ...pages.map((p) => p.url)].some((u) => samePage(u, url))) urls.push(url);
  }
  const rank = (u: string) => (/faq/i.test(u) ? 0 : /reservation|ticket|admission|cover|visit/i.test(u) ? 1 : 2);
  return urls.sort((a, b) => rank(a) - rank(b)).slice(0, MAX_INFO_PAGES);
}

// ── What is already known ──────────────────────────────────────────────────────

/**
 * A price found on another page in an earlier scrape stays until that page is due again, unless
 * the listing now states one itself. The date of the last look is kept either way.
 */
export function withSavedPrice(e: ExtractedEvent, saved: Price | undefined, now: Date): ExtractedEvent {
  if (!saved?.price_checked_at || (isSettled(e) && priceRank(e) >= priceRank(saved))) return e;
  if (Date.parse(saved.price_checked_at) < Date.parse(PRICES_SINCE)) return e;
  const age = now.getTime() - Date.parse(saved.price_checked_at);
  if (!isSettled(saved) || age > KEEP_PRICE_DAYS * 86_400_000) return { ...e, price_checked_at: isSettled(saved) ? null : saved.price_checked_at };
  const { price_type, price_amount, price_confidence, price_checked_at } = saved;
  return { ...e, price_type, price_amount, price_confidence, price_checked_at, minimum_spend_required: e.minimum_spend_required || saved.minimum_spend_required, minimum_spend_amount: e.minimum_spend_amount ?? saved.minimum_spend_amount };
}

/** Shows whose own page is worth opening now: never looked at first, then longest ago, then soonest. */
export function showsToCheck(events: ExtractedEvent[], links: Map<string, string>): ExtractedEvent[] {
  return events
    .filter((e) => links.has(showKey(e)) && e.price_confidence !== "high" && !(isSettled(e) && e.price_checked_at))
    .sort((a, b) => (a.price_checked_at ?? "").localeCompare(b.price_checked_at ?? "") || a.date.localeCompare(b.date))
    .slice(0, MAX_SHOW_PAGES);
}

// ── What the model reads ───────────────────────────────────────────────────────

const PRICE_WORDS = /\$\s?\d|\bprice: |\bfree\b|\bcover\b|\badmission\b|\bentry\b|\bmin(?:imum)?\b/i;

/** The lines of a page that could state a price, each with the line above it for context. */
export function priceLines(text: string, max = 25): string {
  const lines = text.split("\n");
  const keep = new Set<number>();
  lines.forEach((line, i) => {
    if (keep.size >= max * 2 || !PRICE_WORDS.test(line)) return;
    if (i > 0) keep.add(i - 1);
    keep.add(i);
  });
  return [...keep]
    .sort((a, b) => a - b)
    .map((i) => {
      const line = lines[i];
      if (line.length <= 400) return line;
      const at = Math.max(0, line.search(PRICE_WORDS) - 150);
      return line.slice(at, at + 400);
    })
    .join("\n");
}

export type ShowPage = { event: ExtractedEvent; text: string; otherNames?: string[] };

export const pricesSystemPrompt = `You read lines from a music venue's website and copy out the words that state what it costs to get in.
- shows: for each numbered show, price_text is the exact words that state the price of that show, such as "$12 Advance, $15 Day of Show", "General Admission $20" or "Free Event". Include any mandatory food/drink minimum separately in the quote; never treat it as admission. The lines may also mention other shows: ignore their prices. When there are several kinds of ticket, copy the cheapest one that lets anyone in, such as "Standing Room Only $25" rather than "VIP Seating $50". When a total with fees is shown, copy the total, not the part before fees. Use null when no price is stated for this show.
- house: exact sentences from the "Venue" lines that state one entry price or cover for every show, or for every show on certain weekdays, such as "Entry is $35 per person Sunday thru Thursday", "There is never a cover" or "All shows are free unless otherwise listed". Copy the whole sentence, with its weekdays. Leave out prices for one special event, for part of a night, for members, for people under 21, drinks, food, menus, cancellations, private events, and anything true of only some or most shows. Include separately an explicit mandatory minimum that applies to all shows or specified weekdays, even if it states no admission price. Return an empty array if there is none.
Copy words exactly. Never write a price that isn't there.`;

export function pricesPrompt(showPages: ShowPage[], venueLines: string): string {
  const shows = showPages.map(({ event, text }, i) => `## Show ${i + 1}: ${event.event_name}, ${event.date}\n${priceLines(text)}`);
  return [...shows, `## Venue\n${venueLines || "(nothing)"}`].join("\n\n");
}

export const reportPricesTool = {
  type: "function" as const,
  function: {
    name: "report_prices",
    description: "Report the words that state prices",
    parameters: {
      type: "object",
      required: ["shows", "house"],
      properties: {
        shows: {
          type: "array",
          items: {
            type: "object",
            required: ["show", "price_text"],
            properties: { show: { type: "integer", description: "The show's number" }, price_text: { type: ["string", "null"] } },
          },
        },
        house: { type: "array", items: { type: "string" } },
      },
    },
  },
};

// ── From words to prices ───────────────────────────────────────────────────────

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Whether a page names this date, as in "Jan 2", "January 2nd", "2 Jan", "1/2" or "2027-01-02". */
export function namesDate(text: string, date: string): boolean {
  const [, m, d] = date.split("-").map(Number);
  const month = `${MONTHS[m - 1]}[a-z]*\\.?`;
  return (
    text.includes(date) ||
    new RegExp(`\\b${month}\\s+0?${d}(?:st|nd|rd|th)?\\b|\\b0?${d}(?:st|nd|rd|th)?\\s+${month}(?![a-z])|\\b0?${m}[/.]0?${d}(?!\\d)`, "i").test(text)
  );
}

/** The price stated on a show's own page. Sure when the page names both the show and its date. */
export function priceFromShowPage({ event, text, otherNames = [] }: ShowPage, quote: unknown): Price | null {
  if (typeof quote !== "string" || !isGrounded(event, normalizeName(text))) return null;
  const verified = quoteOnPage(quote, quotable(priceLines(text)));
  const price = priceFromQuote(verified, {});
  // Do not import a different show's minimum simply because it shares the same source page.
  const contexts = eventContext(event.event_name, otherNames, text);
  const local = contexts.filter((c) => namesDate(c, event.date) || (contexts.length === 1 && namesDate(text, event.date)));
  const ownMinimums = local.map(minimumSpend).filter((m) => m.minimum_spend_required);
  const ownMinimum = ownMinimums.length && ownMinimums.every((m) => m.minimum_spend_amount === ownMinimums[0].minimum_spend_amount) ? ownMinimums[0] : null;
  if (price.minimum_spend_required && !(verified && local.some((c) => quoteOnPage(verified, quotable(c)))) && !(verified && isGeneral(verified))) {
    delete price.minimum_spend_required;
    delete price.minimum_spend_amount;
  }
  if (ownMinimum && !price.minimum_spend_required) Object.assign(price, ownMinimum);
  if (!isSettled(price) && !price.minimum_spend_required) return null;
  if (!isSettled(price) && price.minimum_spend_required) {
    // A minimum is not a replacement for already verified admission or its confidence.
    return { ...price, price_type: event.price_type, price_amount: event.price_amount, price_confidence: event.price_confidence };
  }
  return { ...price, price_confidence: sureness(price, event.date, namesDate(text, event.date)) };
}

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY = "(sun|mon|tue|wed|thu|fri|sat)(?:day|s|sday|nesday|r|rs|rsday|urday)?s?";

/** Weekdays named in a sentence, 0 for Sunday, or null when it names none. */
export function weekdaysIn(sentence: string): Set<number> | null {
  const text = sentence.toLowerCase().replace(/\bweekends?\b/g, "sat sun").replace(/\bweek(?:days|nights)\b/g, "mon-fri");
  const days = new Set<number>();
  for (const [, a, b] of text.matchAll(new RegExp(`\\b${DAY}\\b(?:\\s*(?:-|\u2013|to|thru|through)\\s*${DAY}\\b)?`, "g"))) {
    const last = DAYS.indexOf(b ?? a);
    for (let d = DAYS.indexOf(a); ; d = (d + 1) % 7) {
      days.add(d);
      if (d === last) break;
    }
  }
  return days.size > 0 ? days : null;
}

// Words that show a sentence isn't a price for every show.
const NOT_EVERY_SHOW =
  /\b(?:most|some|many|select|usually|often|sometimes|typically|generally|occasional(?:ly)?|unless(?! (?:otherwise )?(?:listed|noted|stated|posted|specified|indicated|marked))|except|may|might|varies|vary|cancel\w*|no[- ]shows?|refund\w*|deposit|private|rental|buy ?out|members?|students?|seniors?|new year'?s|happy hour|brunch|(?:before|after|until|till) (?:\d|mid))/i;

// Words that show a sentence is about shows in general. A calendar's "$15 cover" is about one of them.
const EVERY_SHOW = /\b(?:all|every|each|any|always|never|(?:shows|events|performances) are|(?:entry|admission|cover(?: charge)?) (?:is|to))\b/i;
const ONE_DATE = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d|\b\d{1,2}\/\d{1,2}\b/i;
const isGeneral = (q: string) => !NOT_EVERY_SHOW.test(q) && !ONE_DATE.test(q) && (EVERY_SHOW.test(q) || weekdaysIn(q) !== null);

export type HouseRule = { price: Price; days: Set<number> | null };

/** Explicit universal minimum rules are safe to recognize without relying on a model answer. */
export function explicitHouseMinimumLines(text: string): string[] {
  return text.split("\n").map((s) => s.trim()).filter((s) =>
    /\b(?:all|every|each)\s+(?:shows?|events?|performances?|guests?|patrons?|customers?)\b/i.test(s) &&
    isGeneral(s) && minimumSpend(s).minimum_spend_required,
  );
}

export function houseRules(quotes: unknown, venueLines: string): HouseRule[] {
  const page = quotable(venueLines);
  return (Array.isArray(quotes) ? quotes : []).flatMap((q) => {
    const quote = typeof q === "string" && isGeneral(q) ? quoteOnPage(q, page) : null;
    const price = priceFromQuote(quote, {});
    return quote && (isSettled(price) || price.minimum_spend_required) ? [{ price: { ...price, price_confidence: "medium" as const }, days: weekdaysIn(quote) }] : [];
  });
}

/** The venue's usual price on a show's night, when it states exactly one and the show isn't sold separately. */
export function housePrice(e: ExtractedEvent, rules: HouseRule[]): Price | null {
  // New Year's Eve is priced on its own nearly everywhere, and so is a show with its own tickets.
  if (e.price_type === "ticketed" || e.date.endsWith("-12-31")) return null;
  const weekday = new Date(`${e.date}T12:00:00Z`).getUTCDay();
  const fits = rules.filter((r) => (!r.days || r.days.has(weekday)) && isSettled(r.price));
  const amounts = new Set(fits.map((r) => r.price.price_amount));
  if (amounts.size !== 1) return null;
  return fits[0].price;
}

/** A mandatory venue-wide spend is separate from admission, including already priced shows. */
export function houseMinimum(e: ExtractedEvent, rules: HouseRule[]): Pick<Price, "minimum_spend_required" | "minimum_spend_amount"> | null {
  const weekday = new Date(`${e.date}T12:00:00Z`).getUTCDay();
  const fits = rules.filter((r) => (!r.days || r.days.has(weekday)) && r.price.minimum_spend_required);
  if (!fits.length || !fits.every((r) => r.price.minimum_spend_amount === fits[0].price.minimum_spend_amount)) return null;
  return { minimum_spend_required: true, minimum_spend_amount: fits[0].price.minimum_spend_amount };
}
