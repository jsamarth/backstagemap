// "No proof, no listing", on trial. For every coming show, a model copies the venue's own words for the
// day, the time, the price, the place and the kind of night, without being told what we list. The code
// then checks that those words are on the page and agree with our listing.
//
// Nothing here changes a listing or hides one. What the rule would do goes into scrape_logs, which only
// the server can read, under `proof_check`. The pages it judges are saved there by the scraper under
// `page_read`, one row per venue, so a mistake can be replayed on the real page later.

import type OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { priceFromQuote, quotable, quoteOnPage } from "./listingFacts.js";
import { jamNames } from "./jams.js";
import { showPages, type PageRead } from "./showPrices.js";
import { addDays, normalizeName, stripImageCaptions, type ExtractedEvent } from "./scrapeRules.js";

const MODEL = "gpt-4o-mini";
const PAGE_READ = "page_read";
const PROOF_CHECK = "proof_check";
/** Move this up after changing the rule, and every saved page is judged again. */
const PROOF_SINCE = "2027-01-01T04:49:00Z";
const MAX_SAVED_CHARS = 90_000;
const NAMES_PER_CALL = 20;
/** Pages of single shows opened per venue, when the calendar doesn't give a show's day. */
const MAX_OWN_PAGES = 8;

// ── Reading the venue's words ──────────────────────────────────────────────────

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const MONTH = "(?:jan(?:uary)?|feb(?:r[a-z]*ry)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
const FULL_DAY = /\b(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?s?\b/g;
const SHORT_DAY = /\b(su|mo|m|tu|we|w|th|fr|f|sa)\b/g;
const SHORT_DAYS: Record<string, number> = { su: 0, mo: 1, m: 1, tu: 2, we: 3, w: 3, th: 4, fr: 5, f: 5, sa: 6 };
const RANGE = /^\s*(?:[-\u2013\u2014]|to|thru|through)\s*$/;
const ORDINALS: Record<string, number> = { "1st": 1, first: 1, "2nd": 2, second: 2, "3rd": 3, third: 3, "4th": 4, fourth: 4, "5th": 5, fifth: 5, last: -1 };
const NOT_EVERY_WEEK = /\b(?:select|some|every other|alternate|alternating|bi-?weekly|occasional(?:ly)?|rotating|varies|dates? tba|tbd)\b/;
const DAILY = /\b(?:daily|nightly|every (?:day|night)|(?:7|seven) (?:days|nights)|all week)\b/;
/** When the place is open isn't when the music is. */
const HOURS = /\bopen(?:s|ing)?\b(?! (?:mic|jam|decks?|stage|bar))|\b(?:business|bar|kitchen|our) hours\b|\bhours of\b|\bkitchen\b|\bhappy hour\b/;

/** Holidays that are dates, and dates in Spanish, in the words the code reads. "New Year's Eve 2027" can mean the one before 2027. */
const plainDates = (words: string) =>
  words
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    // "31December2026" has no spaces to go by.
    .replace(new RegExp(`\\b(\\d{1,2})(?=(?:${MONTH.replace("\\b\\.?", "")})(?:20\\d\\d)?\\b)`, "g"), "$1 ")
    .replace(new RegExp(`\\b(${MONTH.replace("\\b\\.?", "")})(?=20\\d\\d\\b)`, "g"), "$1 ")
    .replace(/\b(?:new years?'?s?'? eve|nye)\b(?:,? (20\d\d))?/g, (_, y) => (y ? ` dec 31 , ${y} , ${Number(y) - 1} ` : " dec 31 "))
    .replace(/\bnew years?'?s?'? day\b/g, " jan 1 , ")
    .replace(/\b(\d{1,2}) (?:de )?(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)(?:ero|rero|zo|il|o|io|sto|tiembre|ubre|iembre)?\b/g, (_, d, m) => `${d} ${({ ene: "jan", abr: "apr", ago: "aug", dic: "dec" } as Record<string, string>)[m] ?? m}`);

const weekday = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

/** The weekdays that words name, with "Wed through Sat" filled in. */
export function daysNamed(words: string): Set<number> {
  // The "m" of "9 p.m." is no Monday.
  const text = words.toLowerCase().replace(/(\d\s*)([ap])\.\s?m\b\.?/g, "$1$2m");
  let found = [...text.matchAll(FULL_DAY)].map((m) => ({ day: DAYS.indexOf(m[1].slice(0, 3)), at: m.index, end: m.index + m[0].length }));
  if (found.length === 0) found = [...text.matchAll(SHORT_DAY)].map((m) => ({ day: SHORT_DAYS[m[1]], at: m.index, end: m.index + m[0].length }));
  const days = new Set<number>();
  found.forEach((f, i) => {
    const before = found[i - 1];
    if (before && RANGE.test(text.slice(before.end, f.at))) for (let d = before.day; d !== f.day; d = (d + 1) % 7) days.add(d);
    days.add(f.day);
  });
  // "Every weekend night" includes Friday, a weekend brunch doesn't.
  if (days.size === 0 && /\bweekends?\b/.test(text)) return new Set(/\bbrunch\b/.test(text) ? [6, 0] : [5, 6, 0]);
  if (days.size === 0 && /\b(?:weekdays?|weeknights?)\b/.test(text)) return new Set([1, 2, 3, 4, 5]);
  return days;
}

/** The dates that words write out, as MM-DD, with "Dec 29 - Jan 3" filled in. */
export function datesNamed(words: string): Set<string> {
  const text = plainDates(words)
    .replace(/\b20\d\d-(\d\d)-(\d\d)(?:t[\d:.]+z?)?/g, (_, m, d) => ` ${MONTHS[Number(m) - 1] ?? ""} ${Number(d)} , `)
    .replace(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](?:20)?\d\d)?\b(?!\s*[ap]\.?m)/g, (all, m, d) => (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31 ? ` ${MONTHS[Number(m) - 1]} ${Number(d)} , ` : all))
    .replace(/\b\d{1,2}(?::\d\d)?\s*(?:[-\u2013\u2014]\s*\d{1,2}(?::\d\d)?\s*)?[ap]\.?m\b\.?|\b\d{1,2}:\d\d\b/g, " , ")
    .replace(/\b20\d\d\b/g, " ")
    .replace(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MONTH})(?!\\s*\\d)`, "g"), "$2 $1 ");
  const dates = new Set<string>();
  let month = -1;
  let last: { month: number; day: number; end: number } | null = null;
  for (const m of text.matchAll(new RegExp(`\\b(${MONTH})|\\b(\\d{1,2})(?:st|nd|rd|th)?\\b`, "g"))) {
    if (m[1]) {
      month = MONTHS.indexOf(m[1].slice(0, 3));
      continue;
    }
    const day = Number(m[2]);
    if (month < 0 || day < 1 || day > 31) continue;
    const put = (mo: number, d: number) => dates.add(`${String(mo + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
    const between = last ? text.slice(last.end, m.index).replace(new RegExp(`${MONTH}|\\b(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*\\b|,`, "g"), " ") : "";
    if (last && RANGE.test(between)) {
      // Any year does, except that a leap year keeps Feb 29.
      let at = `2028-${String(last.month + 1).padStart(2, "0")}-${String(last.day).padStart(2, "0")}`;
      for (let i = 0; i < 62 && at.slice(5) !== `${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`; i++) {
        put(Number(at.slice(5, 7)) - 1, Number(at.slice(8)));
        at = addDays(at, 1);
      }
    }
    put(month, day);
    last = { month, day, end: m.index + m[0].length };
  }
  return dates;
}

export type Proof = "proven" | "missing" | "other" | "unsure";

/** What one piece of the venue's words says about this date. */
function sayDay(words: string, date: string, today: string): Proof {
  let text = plainDates(words);
  if (HOURS.test(text)) return "missing";
  if (/\b(?:tonight|today)\b/.test(text) && date === today) return "proven";
  const years = text.match(/\b20\d\d\b/g);
  if (years && !years.includes(date.slice(0, 4))) return "other";
  // "Sundays, starting December 6" and "Sundays until September 6" limit a weekly night.
  const limit = new RegExp(`\\b(starting|beginning|since|from|until|till?|through|except)\\b(?: on)?[^,;|]*?((?:${MONTH})\\s*\\d{1,2}|\\d{1,2}/\\d{1,2})(?:st|nd|rd|th)?(?:,? 20\\d\\d)?`, "g");
  if (daysNamed(text.replace(limit, " ")).size > 0) {
    for (const m of [...text.matchAll(limit)]) {
      const day = [...datesNamed(m[2])][0];
      if (!day) continue;
      // The nearest such day to this date, because the page gives no year.
      const year = Number(date.slice(0, 4));
      const near = [year - 1, year, year + 1].map((y) => `${y}-${day}`).sort((a, b) => Math.abs(Date.parse(a) - Date.parse(date)) - Math.abs(Date.parse(b) - Date.parse(date)))[0];
      if (/^(?:starting|beginning|since|from)$/.test(m[1]) && near > date) return "other";
      if (/^(?:until|till?|through)$/.test(m[1]) && near < date) return "other";
      if (m[1] === "except" && near === date) return "other";
    }
    text = text.replace(limit, " ");
  }
  const dates = datesNamed(text);
  if (dates.size > 0) return dates.has(date.slice(5)) ? "proven" : "other";
  const days = daysNamed(text);
  if (days.size > 0) {
    if (!days.has(weekday(date))) return "other";
    if (NOT_EVERY_WEEK.test(text)) return "unsure";
    const which = [...text.matchAll(/\b(1st|2nd|3rd|4th|5th|first|second|third|fourth|fifth|last)\b/g)].map((m) => ORDINALS[m[1]]);
    if (which.length === 0) return "proven";
    const week = Math.ceil(Number(date.slice(8)) / 7);
    return which.includes(week) || (which.includes(-1) && addDays(date, 7).slice(5, 7) !== date.slice(5, 7)) ? "proven" : "other";
  }
  return DAILY.test(text) ? "proven" : "missing";
}

/** Whether the venue's words put the show on this date. `pieces` are quotes that are really on the page. */
export function dayProof(pieces: string[], show: { date: string; time_start?: string | null }, today: string): Proof {
  // A set after midnight can carry the next day's date.
  const dates = show.time_start && show.time_start < "05:00" ? [show.date, addDays(show.date, -1)] : [show.date];
  const said = pieces.flatMap((p) => dates.map((d) => sayDay(p, d, today)));
  return (["proven", "unsure", "other"] as const).find((v) => said.includes(v)) ?? "missing";
}

/** The start times that words give, as HH:MM. Without "am" or "pm" both count. The end of "7 to 10 PM" doesn't. */
export function timesNamed(words: string): Set<string> {
  const text = words.toLowerCase().replace(/(\d\d-\d\d)t(\d\d:\d\d)/g, "$1 $2").replace(/\b(\d{1,2})\.(\d\d)(?=\s*[ap]\.?m)/g, "$1:$2").replace(/\bnoon\b/g, "12:00 pm").replace(/\bmidnight\b/g, "12:00 am");
  const times = new Set<string>();
  const found = [...text.matchAll(/\b(\d{1,2})(?::(\d\d))?(?:\s*([ap])\.?m?\b\.?)?/g)];
  found.forEach((m, i) => {
    const hour = Number(m[1]);
    const before = text.slice(0, m.index);
    if (hour > 23 || (/\$\s*$/.test(before)) || /^\s*[/.]\d|^(?:st|nd|rd|th)\b/.test(text.slice(m.index + m[1].length))) return;
    if (/\b(?:until|till?|ends?(?: at)?)\s*$/.test(before)) return;
    const previous = found[i - 1];
    if (previous && RANGE.test(text.slice(previous.index + previous[0].length, m.index))) return;
    let half = m[3];
    if (!half) {
      const next = found[i + 1];
      const between = next ? text.slice(m.index + m[0].length, next.index) : "";
      const joined = next && /^\s*(?:[-\u2013\u2014,/&+]|to|and)\s*$/.test(between);
      // A bare number counts only next to a time, or after a word that announces one.
      if (!m[2] && !(joined && next[3]) && !/\b(?:at|doors?:?|shows?:?|from|music:?|starts?:?|@)\s*$/.test(before)) return;
      // "6:30 - 8:30pm" starts in the evening too, and "10 - 2am" the evening before.
      const end = joined ? next[3] : undefined;
      half = !end ? "" : RANGE.test(between) && hour % 12 >= Number(next[1]) % 12 ? (end === "p" ? "a" : "p") : end;
    }
    const put = (h: number) => times.add(`${String(h).padStart(2, "0")}:${m[2] ?? "00"}`);
    if (half !== "a" && hour <= 12) put((hour % 12) + 12);
    if (half !== "p") put(half === "a" ? hour % 12 : hour === 12 ? 0 : hour);
  });
  return times;
}

/** "Doors open 9 PM" is about the show, "Doors open at 12 PM on Sundays" about the place. */
const isHours = (text: string) => HOURS.test(daysNamed(text).size > 0 ? text : text.replace(/\bdoors? opens?\b/g, "doors"));

/** Whether the venue's words give this start time for this day. */
export function timeProof(pieces: string[], show: { date: string; time_start: string }, today: string): Proof {
  const start = show.time_start.slice(0, 5);
  let other = false;
  for (const piece of pieces) {
    const text = piece.toLowerCase();
    if (isHours(text)) continue;
    // "Mon-Sat 7PM & 9PM" says nothing about a Sunday.
    const day = sayDay(piece, start < "05:00" ? addDays(show.date, -1) : show.date, today);
    if (day === "other" && sayDay(piece, show.date, today) === "other") continue;
    const times = timesNamed(piece);
    if (times.has(start)) return "proven";
    if (times.size > 0) other = true;
  }
  return other ? "other" : "missing";
}

const STREET = /\b(\d{1,5}(?:-\d{1,4})?) ((?:[nsew]|north|south|east|west)\.? )?([a-z0-9][a-z0-9'.]*(?: [a-z'.]+){0,3}?) (?:st|street|ave|avenue|blvd|boulevard|rd|road|pl|place|pkwy|parkway|broadway|ln|lane|dr|drive|sq|square)\b/;

const TENS: Record<string, string> = { first: "1st", second: "2nd", third: "3rd", fourth: "4th", fifth: "5th", sixth: "6th", seventh: "7th", eighth: "8th", ninth: "9th", tenth: "10th" };

/** The number and street that words give, with "W Broadway" and "West Broadway", or "31-30" and "3130", as one. */
function streetIn(words: string): string | null {
  const text = words.toLowerCase().replace(/[,\n]+/g, " , ").replace(/\bst\. /g, "st ").replace(/\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b/g, (n) => TENS[n]).replace(/\s+/g, " ").replace(/\b([nsew])\.? (?=broadway)/g, (_, d) => `${{ n: "north", s: "south", e: "east", w: "west" }[d as "n"]} `);
  const found = text.match(STREET);
  return found ? `${found[1].replace("-", "")} ${found[3].replace(/(?:st|nd|rd|th)$/, "")}` : null;
}

/** True when the words give a street address, and none of them is the venue's. */
export function isElsewhere(pieces: string[], address: string | null): boolean {
  const own = streetIn(address ?? "");
  const said = pieces.map(streetIn).filter((street) => street !== null);
  return own !== null && said.length > 0 && !said.includes(own);
}

function priceProof(pieces: string[], show: Listed): Proof {
  const prices = pieces.map((p) => priceFromQuote(p, { type: show.price_type, amount: show.price_amount }));
  if (show.price_amount !== null) return prices.some((p) => p.price_amount === Number(show.price_amount)) ? "proven" : prices.some((p) => p.price_amount !== null) ? "other" : "missing";
  return prices.some((p) => p.price_type === "free") ? "proven" : prices.some((p) => p.price_amount !== null) ? "other" : "missing";
}

// ── Asking for the words ───────────────────────────────────────────────────────

export const proofPrompt = `You read a venue's web page and copy out what it says about the shows on a list. You are a careful fact checker: you copy, you never work anything out.

For each numbered show, copy the exact words from the page that are about THAT show:
- day_words: every place where the page says on which day this show is. A show can be listed on several dates: copy each of them, such as "Fri, Jan 8", "Sundays from 5pm, starting December 6" or "every Friday". When the day is in a heading above the show, copy the heading. When a calendar gives the month in one place and the day in another, join them with " | ", such as "January 2027 | 5". At most 12, the soonest dates first.
- time_words: the words that say when this show starts, such as "8PM" or "Doors 7, show 8". When the page gives different times for different days, copy the day with each time, such as "SUNDAY 5PM & 7:30PM".
- price_words: the venue's own words for what it costs to get in to this show, or to every show there. Never a customer's review, a menu or drink price, or a dinner package.
- place_words: the name and address of the place, only when the page gives them next to this show.
- music: "yes" when the page's words show that there is music at it (a band, singer, musician, DJ, dancing to music, karaoke, a music jam or open mic). "no" when the words show that it is something else, such as improv, comedy, a play or fairy tale, drag, storytelling, a talk or a class, even with a score or a song in it. "unclear" when the page gives only a name.
- music_words: the words that decided it.

Rules:
- Opening hours, kitchen hours and happy hours are never the day or time of a show.
- Words about another show, or about the venue in general, don't count, however near they stand. A weekday in the name of another event doesn't count.
- When the page doesn't say, return an empty list. That is a good answer. Many shows have no day or no time on the page.
- Return every show once, with its number.`;

const proofTool = {
  type: "function" as const,
  function: {
    name: "report_words",
    description: "Report the page's own words about each show",
    parameters: {
      type: "object",
      required: ["shows"],
      properties: {
        shows: {
          type: "array",
          items: {
            type: "object",
            required: ["number", "day_words", "time_words", "price_words", "place_words", "music", "music_words"],
            properties: {
              number: { type: "integer" },
              day_words: { type: "array", items: { type: "string" } },
              time_words: { type: "array", items: { type: "string" } },
              price_words: { type: "array", items: { type: "string" } },
              place_words: { type: "array", items: { type: "string" } },
              music: { type: "string", enum: ["yes", "no", "unclear"] },
              music_words: { type: ["string", "null"] },
            },
          },
        },
      },
    },
  },
};

export type Words = { day: string[]; time: string[]; price: string[]; place: string[]; music: "yes" | "no" | "unclear"; musicWords: string | null };

/** The page as the model sees it, without the addresses of links, so that a quote can be found in it again. */
export const readable = (text: string) => stripImageCaptions(text).replace(/\(https?:\/\/[^\s)]*\)/g, "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n");

/** Keeps the quotes that are really on the page. The parts of "January 2027 | 5" are looked for one by one. */
export function onPage(quotes: unknown, page: string): string[] {
  return (Array.isArray(quotes) ? quotes : []).filter(
    (q): q is string => typeof q === "string" && q.trim().length > 0 && q.split("|").every((part) => !part.trim() || quoteOnPage(part, page) !== null),
  );
}

async function askWords(openai: OpenAI, venueName: string, names: string[], text: string): Promise<Map<string, Words>> {
  const page = quotable(text);
  const words = new Map<string, Words>();
  for (let i = 0; i < names.length; i += NAMES_PER_CALL) {
    const chunk = names.slice(i, i + NAMES_PER_CALL);
    const completion = await openai.chat.completions.create(
      {
        model: MODEL,
        temperature: 0,
        messages: [
          { role: "system", content: proofPrompt },
          { role: "user", content: `Venue: ${venueName}\n\nShows:\n${chunk.map((n, k) => `${k + 1}. ${n}`).join("\n")}\n\nPage:\n${text}` },
        ],
        tools: [proofTool],
        tool_choice: { type: "function", function: { name: "report_words" } },
      },
      { timeout: 60_000, maxRetries: 1 },
    );
    const call = completion.choices[0]?.message?.tool_calls?.[0];
    let said: unknown = [];
    try {
      if (call?.type === "function") said = (JSON.parse(call.function.arguments) as { shows?: unknown }).shows;
    } catch {
      // Cut off: these shows stay without an answer.
    }
    for (const row of Array.isArray(said) ? (said as Record<string, unknown>[]) : []) {
      const name = chunk[Number(row?.number) - 1];
      if (!name) continue;
      words.set(name, {
        day: onPage(row.day_words, page),
        time: onPage(row.time_words, page),
        price: onPage(row.price_words, page),
        place: onPage(row.place_words, page),
        music: row.music === "yes" || row.music === "no" ? row.music : "unclear",
        musicWords: typeof row.music_words === "string" ? row.music_words.slice(0, 200) : null,
      });
    }
  }
  return words;
}

// ── What stands beside the name ────────────────────────────────────────────────

/** Lines this short can be a date heading. Longer ones are sentences that happen to name a day. */
const HEADING_CHARS = 45;
const LINES_AWAY = 60;
const HOUR_LINES_AWAY = 10;
/** A layout counts only when this many listings agree with it, so that one lucky neighbor proves nothing. */
const MIN_AGREE = 3;

type Line = { text: string; name: string; dates: boolean };
/** Where the page puts a show's date: in a line above the name, or below it. */
type Layout = "above" | "below" | null;

const ONLY_MONTH = new RegExp(`^\\W*(?:${MONTH})(?: 20\\d\\d)?\\W*$`, "i");
const ONLY_DAY = /^\W*\d{1,2}(?:st|nd|rd|th)?(?:\s*(?:[-\u2013&,]|and)\s*\d{1,2}(?:st|nd|rd|th)?)*\W*$/i;

/** Calendars that put "Jan" and "21" on lines of their own, at most one line apart, get one line for the date. */
function joinDates(lines: string[]): string[] {
  return lines.map((text, i) => {
    if (!ONLY_DAY.test(text)) return text;
    const month = [lines[i - 1], lines[i - 2]].find((l) => l && ONLY_MONTH.test(l));
    return month ? `${month.replace(/\|/g, " ").trim()} ${text.replace(/\|/g, " ").trim()}` : text;
  });
}

const splitAtLinks = (line: string) => (line.length > 200 ? line.replace(/(\(https?:\/\/[^\s)]*\))\s+/g, "$1\n") : line);

const linesOf = (page: string): Line[] =>
  joinDates(
    readable(page.split("\n").map(splitAtLinks).join("\n"))
    .replace(/\]\(https?:\/\/[^\s)]*\)/g, "]")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^(?:https?:\/\/|www\.|images?\/)\S*$/i.test(l) && /[\p{L}\p{N}]/u.test(l)),
  )
    .map((text) => ({ text, name: ` ${normalizeName(text)} `, dates: text.length <= HEADING_CHARS && datesNamed(text).size > 0 }));

/**
 * Whether this line names the show. A name can run over two lines ("Party Pupils Presents:", "Yacht House"),
 * and then the line where it ends counts. `longer` holds other listings whose names contain this one.
 */
function isNamed(lines: Line[], i: number, name: string, longer: string[] = []): boolean {
  if (name.length < 3) return false;
  const joined = i > 0 ? `${lines[i - 1].name.trimEnd()}${lines[i].name}` : "";
  const has = (n: string) => lines[i].name.includes(` ${n} `) || (joined.includes(` ${n} `) && !lines[i - 1].name.includes(` ${n} `));
  return has(name) && !longer.some(has);
}

/** The words in the line itself around the name. A page without line breaks is one long line. */
function around(line: Line, eventName: string): string {
  const at = line.text.toLowerCase().indexOf(eventName.toLowerCase());
  return at < 0 || line.text.length <= 200 ? line.text : line.text.slice(Math.max(0, at - 60), at + eventName.length + 60);
}

/** Takes the name out, however the page punctuates it. */
function withoutName(text: string, name: string): string {
  const plain = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return plain.replace(new RegExp(`(?<![a-z0-9])${name.split(" ").join("[^a-z0-9]+")}(?![a-z0-9])`, "g"), " ");
}

const proves = (words: string, show: Listed, today: string) => dayProof([words], show, today) === "proven";

function headingFrom(lines: Line[], at: number, layout: "above" | "below"): number {
  const step = layout === "above" ? -1 : 1;
  for (let i = at + step, n = 0; i >= 0 && i < lines.length && n < LINES_AWAY; i += step, n++) if (lines[i].dates) return i;
  return -1;
}

/**
 * Finds dates and times that stand beside a show's name, without a model. In a long calendar the model
 * loses its place, and of a show with six dates it often quotes one. Weekdays count only in the line
 * that has the name, because a weekday near a name is how wrong nights were listed in the first place.
 */
export function besideNames(pages: PageRead[], shows: Listed[], today: string): (show: Listed) => { day: boolean; time: boolean } {
  const names = [...new Set(shows.map((s) => normalizeName(s.event_name)))];
  const longerThan = new Map(names.map((n) => [n, names.filter((m) => m !== n && ` ${m} `.includes(` ${n} `))]));
  const named = (lines: Line[], i: number, name: string) => isNamed(lines, i, name, longerThan.get(name));
  const read = pages.map((p) => {
    const lines = linesOf(p.text);
    const distance = (s: Listed, layout: "above" | "below") =>
      Math.min(
        ...lines.map((_, i) => {
          const heading = named(lines, i, normalizeName(s.event_name)) ? headingFrom(lines, i, layout) : -1;
          return heading >= 0 && proves(lines[heading].text, s, today) ? Math.abs(heading - i) : Infinity;
        }),
      );
    // A page that prints each name twice has the right date on both sides of it, so the closer side gets the vote.
    // When the date stands right above and right below every name, either side will do.
    let above = 0;
    let below = 0;
    let both = 0;
    for (const s of shows) {
      const [up, down] = [distance(s, "above"), distance(s, "below")];
      if (up < down) above++;
      if (down < up) below++;
      if (up === down && up < Infinity) both++;
    }
    const layout: Layout = Math.max(above, below) + both < MIN_AGREE || (above === below && above > 0) ? null : above >= below ? "above" : "below";
    return { lines, layout };
  });
  return (show) => {
    const name = normalizeName(show.event_name);
    const found = { day: false, time: false };
    for (const { lines, layout } of read) {
      lines.forEach((line, i) => {
        if (!named(lines, i, name)) return;
        // A name over two lines is taken out as a whole, so that its second half can't pass for a day.
        const whole = line.name.includes(` ${name} `) ? line : { ...line, text: `${lines[i - 1].text} ${line.text}` };
        const own = around(whole, show.event_name);
        // The name itself proves nothing: "Sunday Jazz" can be on any day.
        const inLine = proves(withoutName(own, name), show, today);
        const heading = layout ? headingFrom(lines, i, layout) : -1;
        if (!inLine && !(heading >= 0 && proves(lines[heading].text, show, today))) return;
        found.day = true;
        if (!show.time_start) return;
        const start = show.time_start.slice(0, 5);
        const near = [own, ...(heading >= 0 ? [lines[heading].text] : [])];
        // The nearest hour on the date's side is the show's, unless another show stands in between.
        const step = layout === "above" ? -1 : 1;
        for (let k = i + step; layout && Math.abs(k - i) <= HOUR_LINES_AWAY && lines[k]; k += step) {
          if (lines[k].dates && k !== heading) break;
          if (names.some((n) => n !== name && named(lines, k, n))) break;
          if (k === heading || lines[k].text.length > HEADING_CHARS || timesNamed(lines[k].text).size === 0) continue;
          near.push(lines[k].text);
          break;
        }
        if (near.some((t) => !isHours(t.toLowerCase()) && timesNamed(t).has(start))) found.time = true;
      });
    }
    return found;
  };
}

// ── What the rule would do ─────────────────────────────────────────────────────

export type Listed = {
  event_name: string;
  date: string;
  time_start: string | null;
  price_type: string | null;
  price_amount: number | null;
  /** High and medium mean that a scrape found the price in the venue's own words. */
  price_confidence?: string | null;
  event_type: string;
};

const OTHER_KIND = /\b(?:comed(?:y|ies|ians?|ic)|stand-?up|improv\w*|theat(?:er|re|rical)|a play|playwright|drag|burlesque|storytell\w*|class(?:es)?|workshops?|lessons?|yoga|talks?|lectures?|readings?|poetry|trivia|films?|movies?|screenings?|magic|circus|puppets?|fairy ?tale|bingo|market|wrestling)\b/;
const MUSIC_WORDS = /\b(?:music\w*|sing\w*|songs?|bands?|djs?|danc\w*|jam|concerts?|open mic|karaoke)\b/;

export type Verdict = { hold: string[]; blank: string[] };

/**
 * What the rule would do with one listing. `beside` is what the code itself found next to the name.
 */
export function judge(show: Listed, words: Words, venue: { address: string | null }, today: string, beside = { day: false, time: false }): Verdict {
  const hold: string[] = [];
  const blank: string[] = [];
  let day = beside.day ? "proven" : dayProof(words.day, show, today);
  // "Karaoke Mondays" and "New Year's Eve Party" give their own day, as long as the page doesn't give another.
  if (day === "missing" && dayProof([show.event_name], show, today) === "proven") day = "proven";
  if (day !== "proven") hold.push(`day ${day}`);
  if (isElsewhere(words.place, venue.address)) hold.push("another address");
  const namesMusic = /\b(?:live music|karaoke|djs?|jazz|band|trio|quartet|quintet|orchestra)\b/i.test(show.event_name);
  // Of a band or a dance night it doesn't know, the model says "no", so its words must name another kind of event.
  // No sign of music either way is left to vetting.ts, which has already judged every show.
  const why = (words.musicWords ?? "").toLowerCase();
  if (words.music === "no" && !namesMusic && OTHER_KIND.test(why) && !MUSIC_WORDS.test(why)) hold.push("not music");
  if (show.time_start) {
    const time = beside.time ? "proven" : timeProof(words.time, { date: show.date, time_start: show.time_start }, today);
    if (time !== "proven") blank.push(`time ${time}`);
  }
  if (show.price_amount !== null || show.price_type === "free") {
    const price = priceProof(words.price, show);
    const found = show.price_confidence === "high" ? ["missing", "other"] : show.price_confidence === "medium" ? ["missing"] : [];
    if (price !== "proven" && !found.includes(price)) blank.push(`price ${price}`);
  }
  return { hold, blank };
}

// ── The trial run ──────────────────────────────────────────────────────────────

type SavedRead = { pages: PageRead[]; raw: unknown[] };

/** Keeps what a scrape read and what the model answered, one row per venue. Never fails the scrape. */
export async function saveRead(supabase: SupabaseClient, venueId: string, pages: PageRead[], raw: unknown[]) {
  try {
    let left = MAX_SAVED_CHARS;
    const kept = pages.map(({ url, text }) => {
      const part = text.slice(0, left);
      left -= part.length;
      return { url, text: part };
    });
    // Postgres can't store this character.
    const body = JSON.stringify({ pages: kept, raw } satisfies SavedRead).replace(/\\u0000/g, "");
    const { data, error } = await supabase.from("scrape_logs").insert({ venue_id: venueId, workflow: PAGE_READ, status: "success", error: body }).select("id").single();
    if (error) throw new Error(error.message);
    await supabase.from("scrape_logs").delete().eq("venue_id", venueId).eq("workflow", PAGE_READ).neq("id", (data as { id: string }).id);
  } catch (err) {
    console.warn(`[proof] page not kept for ${venueId}: ${(err as Error).message}`);
  }
}

type Log = { id: string; venue_id: string; created_at: string };

/**
 * Whether the latest read found this listing. One that an earlier read saved, from a calendar that now
 * ends sooner or didn't load, can't be judged by these pages.
 */
export function wasRead(show: Listed, raw: unknown[]): boolean {
  const name = normalizeName(show.event_name);
  const day = show.date.slice(5);
  return (raw as { event_name?: string; date?: string; when_text?: string | null }[]).some(
    (r) => {
      if (normalizeName(r.event_name ?? "") !== name) return false;
      // The code gives a night that the page calls "Mondays", or "Jan 12 - Jan 17", the rest of its dates.
      const dates = datesNamed(r.when_text ?? "");
      return r.date === show.date || dates.size === 0 || dates.has(day);
    },
  );
}

/** Judges the listings of one venue against its saved pages. */
export async function checkVenue(
  openai: OpenAI,
  venue: { id: string; name: string; address: string | null },
  shows: Listed[],
  read: SavedRead,
  today: string,
  readPage: (url: string, pages: PageRead[]) => Promise<string | null>,
) {
  const names = [...new Set(shows.map((s) => s.event_name))];
  const words = await askWords(openai, venue.name, names, readable(read.pages.map((p) => `## Page: ${p.url}\n\n${p.text}`).join("\n\n")));
  const beside = besideNames(read.pages, shows, today);

  // The show's own page often has the day or the hour that the calendar leaves out.
  const links = showPages(shows as unknown as ExtractedEvent[], read.pages);
  const linkOf = (s: Listed) => links.get(`${s.date}|${normalizeName(s.event_name)}`);
  const own = new Map<string, string>();
  for (const s of shows) {
    const w = words.get(s.event_name);
    const link = linkOf(s);
    if (!w || !link || own.has(link) || own.size >= MAX_OWN_PAGES) continue;
    const { hold, blank } = judge(s, w, venue, today, beside(s));
    if (hold.length > 0 || blank.some((b) => b.startsWith("time"))) own.set(link, s.event_name);
  }
  // By address, because the dates of one show can each have a page of their own.
  const onOwn = new Map<string, Words>();
  for (const [url, name] of own) {
    const text = await readPage(url, read.pages);
    const said = text ? (await askWords(openai, venue.name, [name], readable(text).slice(0, 20_000))).get(name) : undefined;
    if (said) onOwn.set(url, said);
  }
  const allWords = (s: Listed): Words | undefined => {
    const w = words.get(s.event_name);
    const more = onOwn.get(linkOf(s) ?? "");
    if (!w || !more) return w;
    return { day: [...w.day, ...more.day], time: [...w.time, ...more.time], price: [...w.price, ...more.price], place: [...w.place, ...more.place], music: more.music === "unclear" ? w.music : more.music, musicWords: more.musicWords ?? w.musicWords };
  };

  return {
    unanswered: names.filter((n) => !words.has(n)),
    words: Object.fromEntries(words),
    ownPages: Object.fromEntries(onOwn),
    shows: shows.flatMap((s) => {
      const w = allWords(s);
      return w ? [{ name: s.event_name, date: s.date, time: s.time_start, page: linkOf(s) ?? null, ...judge(s, w, venue, today, beside(s)) }] : [];
    }),
  };
}

/** Judges the venues read since their last check, and saves the report. Changes no listing. */
export async function checkProof(
  supabase: SupabaseClient,
  openai: OpenAI,
  today: string,
  readPage: (url: string, pages: PageRead[]) => Promise<string | null>,
  { budgetMs = 240_000, concurrency = 3 } = {},
) {
  const began = Date.now();
  const logs = async (workflow: string) => {
    const { data, error } = await supabase.from("scrape_logs").select("id, venue_id, created_at").eq("workflow", workflow).order("created_at").limit(1000);
    if (error) throw new Error(error.message);
    return (data ?? []) as Log[];
  };
  const [reads, checks] = [await logs(PAGE_READ), await logs(PROOF_CHECK)];
  const checkedAt = new Map(checks.map((c) => [c.venue_id, c.created_at]));
  const queue = reads.filter((r) => {
    const checked = Date.parse(checkedAt.get(r.venue_id) ?? "") || 0;
    return checked < Date.parse(r.created_at) || checked < Date.parse(PROOF_SINCE);
  });
  const summary = { due: queue.length, venues: 0, shows: 0, hold: 0, blank: 0, failed: 0 };
  const worker = async () => {
    while (queue.length > 0 && Date.now() - began < budgetMs) {
      const log = queue.shift()!;
      try {
        const row = await supabase.from("scrape_logs").select("error, venues(id, name, address)").eq("id", log.id).single();
        const shows = await supabase
          .from("show_details")
          .select("event_name, date, time_start, price_type, price_amount, price_confidence, event_type")
          .eq("venue_id", log.venue_id)
          .gte("date", today)
          .is("hidden_reason", null)
          .order("date")
          .limit(400);
        if (row.error || shows.error) throw new Error((row.error ?? shows.error)!.message);
        const { error: body, venues: venue } = row.data as unknown as { error: string; venues: { id: string; name: string; address: string | null } };
        const byHand = jamNames(venue.id);
        const read = JSON.parse(body) as SavedRead;
        const coming = (shows.data as Listed[]).filter((s) => !byHand.includes(s.event_name));
        const listed = coming.filter((s) => wasRead(s, read.raw));
        const report = { notRead: coming.length - listed.length, ...(listed.length > 0 ? await checkVenue(openai, venue, listed, read, today, readPage) : { shows: [] }) };
        const saved = await supabase.from("scrape_logs").insert({ venue_id: venue.id, workflow: PROOF_CHECK, status: "success", error: JSON.stringify(report).replace(/\\u0000/g, "") }).select("id").single();
        if (saved.error) throw new Error(saved.error.message);
        await supabase.from("scrape_logs").delete().eq("venue_id", venue.id).eq("workflow", PROOF_CHECK).neq("id", (saved.data as { id: string }).id);
        summary.venues++;
        summary.shows += report.shows.length;
        summary.hold += report.shows.filter((s) => s.hold.length > 0).length;
        summary.blank += report.shows.filter((s) => s.hold.length === 0 && s.blank.length > 0).length;
      } catch (err) {
        summary.failed++;
        console.warn(`[proof] ${log.venue_id}: ${(err as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return summary;
}
