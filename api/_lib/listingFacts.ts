// Pure helpers that decide a show's price, genre and type from words on the venue's page.
// The model quotes the page and this file reads the quote, so a guess never becomes "Free".

export const GENRES = [
  "jazz", "blues", "rock", "metal", "pop", "electronic", "hip_hop", "rnb_soul", "latin", "folk_country",
  "classical", "global",
] as const;
export type Genre = (typeof GENRES)[number];

export type PriceType = "free" | "cover" | "ticketed";
/** "high": stated for this show. "medium": on the venue's site, but not tied to this one show. */
export type PriceConfidence = "high" | "medium";
export type Price = {
  price_type: PriceType | null;
  price_amount: number | null;
  /** A separate mandatory food/drink/item spend, never the admission price. */
  minimum_spend_required?: boolean;
  minimum_spend_amount?: number | null;
  /** Null when there is no price, or nothing on the page backs it up. */
  price_confidence: PriceConfidence | null;
  /** When the show's own page or the venue's info pages were last read for a price. */
  price_checked_at: string | null;
};
export type EventType = "live_band" | "dj" | "open_mic" | "jam_session";

const flat = (s: string) =>
  s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();

/** Prepares a page once so many quotes can be checked against it. */
export const quotable = flat;

/** The quote in lowercase if it is really on the page, or null. `page` comes from quotable(). */
export function quoteOnPage(quote: string | null | undefined, page: string): string | null {
  const q = flat(quote ?? "");
  return q.length > 0 && forEntry(q, page).includes(q) ? q : null;
}

/**
 * Where to look for a quote. "free" alone could be copied from "free parking", and "$15" alone from
 * "$15 face value", so those go first.
 */
function forEntry(quote: string, page: string): string {
  if (quote === "free") return page.replace(NOT_FREE_ENTRY, " ");
  return /^\$\s?[\d,.]+(?:\s*(?:per |\/ ?|a )(?:person|guest|head))?$/.test(quote) ? page.replace(HOURLY, " ").replace(PART_OF_PRICE, " ").replace(MENU, " ").replace(MINIMUM, " ").replace(QUALIFIED_MINIMUM, " ") : page;
}

// ── Price ──────────────────────────────────────────────────────────────────────

// "Free" that isn't about getting in, or only holds for part of the night.
const NOT_FREE_ENTRY =
  /\bfeel free\b|\b(?:smoke|gluten|sugar|fee|commission|hassle)[- ]free\b|\b(?!cover)\w+-free\b|\bfree (?:[a-z]+ ){0,2}(?:parking|wi-?fi|drinks?|food|pizza|shots?|popcorn|snacks|buffet|gifts?|shipping|before|until|till|for members)\b/g;
// "$20 minimum", but not "$35 plus a two drink minimum", where $35 is the price.
const MINIMUM =
  /\$\s?\d+(?:\.\d+)?(?:\bfood (?:&|and) (?:drinks?|beverages?|bev)\b|(?!\b(?:plus|and(?! drink\b)|with|w\/|cover|entry|admission|tickets?)\b)[^.;,|+&]){0,30}\bmin(?:imum)?\.?\b/g;
// What a private room costs, such as "$36/hr" or "$9 per person per hour", isn't what a show costs.
const HOURLY = /\$\s?\d+(?:\.\d+)?\s*(?:(?:\/|per|a)\s*(?:person|people|guest|kid|room)\s*)?(?:\/|per|an)\s*(?:hour|hr)\b/g;
/** More than this buys a room or a whole venue for a night. The dearest real show we list, on New Year's Eve, is $275. */
const MAX_ENTRY = 500;
// A minimum may be stated without a dollar amount (two drinks or one item).
const ITEM_MINIMUM = /\b(?:a|one|two|three|[1-9]x?)\s*(?:food\s*(?:\/|and|&)\s*drink|drinks?|items?|beverages?)\s+min(?:imum)?\b/gi;
const QUALIFIED_MINIMUM = /\b(?:minimum(?: spend| purchase)?|min\.?)\s*(?:of\s*)?\$\s?(\d+(?:\.\d+)?)/gi;

// Negation belongs to the minimum clause, not a preceding "no cover".
const NEGATED_MINIMUM = /\b(?:no|without(?: a)?|not a)\s+(?:(?:\$\s?\d+(?:\.\d+)?|a|one|two|three|[1-9])\s*(?:(?:food\s*(?:\/|and|&)\s*drink|drinks?|items?|beverages?|food|purchase|spend)\s+)?)?min(?:imum)?\b(?:\s+(?:spend|purchase)(?:\s+of)?\s*\$\s?\d+(?:\.\d+)?)?|(?:\$\s?\d+(?:\.\d+)?|a|one|two|three|[1-9])\s*(?:(?:food\s*(?:\/|and|&)\s*drink|drinks?|items?|beverages?|food)\s+)?min(?:imum)?\b\s+(?:is\s+)?not required\b/gi;
const MANDATORY_DONATION = /(?:\b(?:required|mandatory)\s+(?:donation(?:\s+of)?\s*)?\$\s?(\d+(?:\.\d+)?)\s*(?:donation\b)?|\$\s?(\d+(?:\.\d+)?)\s*(?:mandatory|required)\s+donation\b|\$\s?(\d+(?:\.\d+)?)\s*donation\s+(?:is\s+)?(?:required|mandatory)\b)/gi;
const withoutNegatedMinimums = (s: string) => s.replace(NEGATED_MINIMUM, " ");

/** Recognizes mandatory spend separately from admission; suggested donations are not a minimum. */
export function minimumSpend(input: string | null): { minimum_spend_required: boolean; minimum_spend_amount: number | null } {
  const text = withoutNegatedMinimums(quotable(input ?? "")).replace(DONATION, " ");
  const money = [...text.matchAll(new RegExp(MINIMUM.source, "g")), ...text.matchAll(new RegExp(QUALIFIED_MINIMUM.source, "gi"))]
    .map((m) => Number(m[0].match(/\$\s?(\d+(?:\.\d+)?)/)?.[1]))
    .filter((n) => Number.isFinite(n) && n > 0 && n <= 10_000);
  const minimum_spend_required = money.length > 0 || new RegExp(ITEM_MINIMUM.source, "i").test(text);
  return { minimum_spend_required, minimum_spend_amount: money.length ? Math.max(...money) : null };
}

/** Free entry with a mandatory spend is not an actually free night. */
export function isActuallyFree(show: { price_type: string | null; minimum_spend_required?: boolean | null; minimum_spend_amount?: number | null }): boolean {
  return show.price_type === "free" && !show.minimum_spend_required && !show.minimum_spend_amount;
}

/** "Free" or an amount, or null when the venue's site states neither. */
export function knownPrice(e: { price_type: string | null; price_amount: number | null; minimum_spend_required?: boolean | null; minimum_spend_amount?: number | null }): string | null {
  if (e.minimum_spend_required || e.minimum_spend_amount) {
    const min = e.minimum_spend_amount == null ? "Purchase minimum" : `$${e.minimum_spend_amount} minimum`;
    return e.price_amount ? `$${e.price_amount} + ${min}` : e.price_type === "free" ? `Free entry · ${min}` : min;
  }
  if (e.price_type === "free") return "Free";
  if (e.price_amount == null) return null;
  return `$${Number.isInteger(e.price_amount) ? e.price_amount : e.price_amount.toFixed(2)}`;
}
// Parts of a total: "$20.87 ($15.00 Face value + $5.87 Fees)".
const PART_OF_PRICE = /\$\s?\d+(?:\.\d+)?\s*(?:face value|(?:in |service |booking |ticket )?fees?\b)/g;
// "A mandatory $25 fixed price menu for people under 21" is dinner, not the price of the show.
const MENU = /\$\s?\d+(?:\.\d+)?\s*(?:(?:per person|fixed|set|price|course|tasting|dinner|brunch|food|\w+-course|prix[- ]fixe|fixed-price)\s+)*(?:menu|prix[- ]fixe)\b/g;
const AMOUNT = /(?:\$\s?|\bprice: )(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?/g;

// "Free ($10 suggested donation)" is free: nobody has to pay a suggestion.
const DONATION = /\$\s?\d+(?:\.\d+)?\s*(?:suggested )?donation\b|\bsuggested donation:?(?: of)? \$\s?\d+(?:\.\d+)?/g;
const FREE_ENTRY = /\bfree\b|\b(?:no|never a) cover\b|\$\s?0\b/;

/** Reads a price from the page's own words. No quote, or a quote that names no price, means unknown. */
export function priceFromQuote(quote: string | null, said: { type?: string | null; amount?: number | null }): Price {
  quote = quote ? quotable(quote) : null;
  const price = (price_type: PriceType | null, price_amount: number | null = null): Price => ({
    price_type,
    price_amount,
    price_confidence: null,
    price_checked_at: null,
    ...(minimumSpend(quote).minimum_spend_required ? minimumSpend(quote) : {}),
  });
  if (!quote) return price(null);
  const entry = withoutNegatedMinimums(quote).replace(HOURLY, " ").replace(MINIMUM, " ").replace(QUALIFIED_MINIMUM, " ").replace(ITEM_MINIMUM, " ").replace(PART_OF_PRICE, " ").replace(MENU, " ").replace(NOT_FREE_ENTRY, " ");
  // Explicitly required donation is a mandatory admission charge, not a suggestion.
  const mandatoryDonations = [...entry.matchAll(MANDATORY_DONATION)]
    .filter((m) => /donation/i.test(m[0]))
    .map((m) => Number(m[1] ?? m[2] ?? m[3]))
    .filter((n) => Number.isFinite(n) && n > 0 && n <= 10_000);
  const text = entry.replace(DONATION, " ");
  const amounts = [...mandatoryDonations, ...[...text.matchAll(AMOUNT)].map((m) => Number(m[1].replace(/,/g, "") + (m[2] ?? ""))).filter((n) => n > 0 && n <= 10_000)];
  if (amounts.length > 0) {
    if (Math.min(...amounts) > MAX_ENTRY) return price(null);
    const amount = said.amount != null && said.amount <= MAX_ENTRY && amounts.includes(said.amount) ? said.amount : Math.min(...amounts);
    const cover = said.type === "cover" || /\bcover\b|\bdoor\b/.test(text);
    return price(cover ? "cover" : "ticketed", amount);
  }
  // "price: 0" in a page's event data doesn't count: ticket plugins write it when a price is missing.
  if (FREE_ENTRY.test(text)) return price("free");
  if (/\bcover\b/.test(text)) return price("cover");
  if (/\btickets?\b|\btix\b/.test(text)) return price("ticketed");
  return price(null);
}

/** Free or an amount, which is all the site shows as a price. */
export const isSettled = (p: Pick<Price, "price_type" | "price_amount">) => p.price_type === "free" || p.price_amount !== null;

/**
 * A price stated for one show is sure, except "Free" on New Year's Eve: tickets are often free
 * online for a party that charges at the door.
 */
export const sureness = (p: Price, date: string, statedForShow: boolean): PriceConfidence =>
  statedForShow && !(p.price_type === "free" && date.endsWith("-12-31")) ? "high" : "medium";

/**
 * Whether the quote stands below this show's name with no other show's name in between, so it
 * can't be a neighbour's price. `page` comes from quotable().
 */
export function belongsToShow(quote: string, name: string, otherNames: string[], page: string): boolean {
  const own = flat(name);
  page = forEntry(quote, page);
  const others = otherNames.map(flat).filter((n) => n.length >= 3 && n !== own && !own.includes(n));
  for (let at = page.indexOf(quote); at >= 0; at = page.indexOf(quote, at + 1)) {
    const start = page.lastIndexOf(own, at);
    if (start < 0 || at - start > 800) continue;
    const between = page.slice(start + own.length, at);
    if (!others.some((n) => between.includes(n))) return true;
  }
  return false;
}

// ── Weekdays ───────────────────────────────────────────────────────────────────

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

/**
 * Whether the sentence around a quote is only about other weekdays. "For Friday and Saturday evenings
 * there is a $50 per person minimum" says nothing about a Tuesday. `page` comes from quotable().
 */
export function isForOtherDays(quote: string, date: string, page: string): boolean {
  const at = page.indexOf(quote);
  if (at < 0) return false;
  const start = Math.max(0, ...[". ", "! ", "? ", "| "].map((stop) => page.lastIndexOf(stop, at)), at - 120);
  const end = page.indexOf(". ", at + quote.length);
  const days = weekdaysIn(page.slice(start, end < 0 ? at + quote.length : Math.min(end, at + quote.length + 60)));
  return days !== null && !days.has(new Date(`${date}T12:00:00Z`).getUTCDay());
}

// ── Genre ──────────────────────────────────────────────────────────────────────

const GENRE_WORDS: Record<Genre, RegExp> = {
  jazz: /\bjazz|jazz\b|\bbebop\b|\bbig band\b|\bswing\b/i,
  blues: /\bblues\b/i,
  rock: /\brock\b|\bgrunge\b|\bshoegaze\b|\brockabilly\b|(?<!\bhardcore )\bpunk\b|\bemo\b|\bindie\b(?![- ](?:pop|folk|electronic|dance|r&b)\b)/i,
  metal: /\b(?:\w+)?metal(?:core)?\b|\bhardcore\b(?! (?:techno|dance|rave)\b)|\bgrindcore\b|\bsludge\b|\bthrash\b/i,
  pop: /\bpop\b(?![- ]?up)|\bsynth-?pop\b/i,
  electronic:
    /\btechno\b|\b(?:deep|tech|acid|afro|chicago|progressive) house\b|\bhouse music\b|\belectronic(?:a)?\b|\belectro\b|\beurodance\b|\bbig beat\b|\bambient\b|\bedm\b|\btrance\b|\braves?\b|\bdisco\b|\bdrum (?:and|&|n) bass\b|\bdnb\b|\bdubstep\b/i,
  hip_hop: /\bhip[- ]?hop\b|\brap\b|\brapper\b/i,
  rnb_soul: /\br ?(?:&|and|n) ?b\b|\brnb\b|\bsoul\b|\bfunk\b|\bgospel\b|\bmotown\b/i,
  latin: /\blatin\b|\bsalsa\b|\bcumbia\b|\bbachata\b|\breggaeton\b|\bmerengue\b|\bbossa nova\b|\bsamba\b|\bflamenco\b|\btango\b|\bmariachi\b/i,
  folk_country: /\bfolk\b|\bcountry\b|\bbluegrass\b|\bamericana\b|\bhonky[- ]tonk\b|\bbuckin\b|\bseisi[uú]n\b|\bsinger[- ]songwriters?\b/i,
  classical: /\bclassical\b|\bsymphon(?:y|ic)\b|\bstring (?:quartet|orchestra)\b|\bchamber (?:music|orchestra|ensemble)\b|\bopera\b|\bphilharmonic\b/i,
  global: /\bafro-?beats?\b|\breggae\b|\bdancehall\b|\bklezmer\b|\bbalkan\b|\bcalypso\b|\bsoca\b|\bhighlife\b/i,
};

/** Genres named in the text. More than three means "a bit of everything", which helps nobody choose. */
export function genresIn(...texts: (string | null | undefined)[]): Genre[] {
  const text = texts.filter(Boolean).join(" | ");
  const found = GENRES.filter((g) => GENRE_WORDS[g].test(text));
  return found.length > 3 ? [] : found;
}

// ── Open mics and jams ─────────────────────────────────────────────────────────

const OPEN_MIC = /\bopen[- ]?mic\b/i;
const SURE_JAM =
  /\bopen jam\b|\bjam session\b|\b(?:jazz|blues|funk|vocal|bluegrass|old[- ]th?(?:yme|ime)|community|weekly|monthly)\b[^|]{0,20}\bjam\b|\bseisi[uú]n\b/i;
const MAYBE_JAM = /(?<!\bpearl )\bjam\b|\bsession\b/i;

/** Corrects the model's type where the listing's own words settle it. */
export function eventTypeFrom(said: EventType, name: string, description?: string | null): EventType {
  if (OPEN_MIC.test(name)) return "open_mic";
  if (SURE_JAM.test(name)) return "jam_session";
  if (said !== "open_mic" && said !== "jam_session") return said;
  if (LISTENING.test(name)) return "live_band";
  if (/\bopen decks\b/i.test(name)) return "dj";
  if (/\bkaraoke\b/i.test(name)) return "live_band";
  const text = `${name} | ${description ?? ""}`;
  return OPEN_MIC.test(text) || MAYBE_JAM.test(text) ? said : "live_band";
}

/** Records played for an audience, such as "Listening session: Anita O'Day". */
const LISTENING = /\blistening (?:session|series|party)\b/i;

/** Music that the database has no type for, so its name decides the label. */
export function labelFromName(name: string): string | null {
  if (/\bkaraoke\b/i.test(name)) return "Karaoke";
  return LISTENING.test(name) ? "Listening session" : null;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

const KIND_OF_NIGHT = /\b(?:karaoke|djs?|music|bands?|jazz|blues|salsa|piano|open mic|open decks|jam|party|parties|dance|dancing|artists?|musicians?)\b/i;
const AROUND_A_KIND =
  /\b(?:live|the|a|an|and|with|by|at|of|in|on|every|weekly|nightly|daily|resident|house|guest|nyc|new york|night|nite|nights|evening|session|sessions|bar|show|shows|set|sets|spinning|vinyl|latin|rock|request|late|happy hour|(?:sun|mon|tues|wednes|thurs|fri|satur)days?|s)\b/gi;

// "DJ Premier", "The Band" and "The Music" are acts, though each word alone names nobody.
const STILL_AN_ACT = /^\s*(?:the (?:band|music|artist)|dj (?!(?:nights?|nites?|sets?|sessions?|shows?|part(?:y|ies)|dance|dancing|music|karaoke|and|on|at|in|every)\b)[\p{L}\d].*)\s*$/iu;

/**
 * Whether this is the name of someone who performs. "Karaoke Night", "DJs" and "Live Jazz" only say what
 * kind of night it is. The model that picks out performers put such names in brackets, as in "[Karaoke]".
 */
export function isNamedAct(name: string): boolean {
  if (/^\s*\[.*\]\s*$/.test(name)) return false;
  if (/\b(?:artists|musicians)\s*$/i.test(name)) return false;
  if (!KIND_OF_NIGHT.test(name) || STILL_AN_ACT.test(name)) return true;
  const rest = name.replace(new RegExp(KIND_OF_NIGHT, "gi"), " ").replace(AROUND_A_KIND, " ");
  return /[\p{L}\d]/u.test(rest);
}

const SAYS_MUSIC = /\b(?:music|bands?|djs?|jazz|blues|concert|karaoke|jam|trio|quartet|quintet|orchestra|dance party)\b/i;
const FOOD = "(?:wings?|beers?|shots?|tacos?|oysters?|burgers?|margaritas?|margs|cocktails?|drafts?|pizza|slices?|wine|steak|lobster)";
const NOT_MUSIC = new RegExp(
  [
    `\\$\\d+(?:\\.\\d\\d)? ${FOOD}\\b`,
    `\\b${FOOD} (?:mon|tues|wednes|thurs|fri|satur|sun)days?\\b`,
    "\\b(?:trivia|bingo|mah-?jongg?|spelling bee|watch part(?:y|ies)|puppet show|movie night|(?:film|movie) screening|story ?(?:slam|collider)|poetry slam|speed dating|swingers party|stand-?up comedy|comedy (?:night|show|hour|open mic)|(?:chess|video game|smash bros\\.?|ping pong|pool|poker)[^|]{0,20} tournament)\\b",
    "^\\s*(?:happy )?(?:valentine['’]?s day|st\\.? patrick['’]?s day|(?:inter)?national [\\w'’ ]+ day|cinco de mayo|(?:mother|father)['’]?s day)\\s*$",
  ].join("|"),
  "i",
);

/**
 * Listings whose name alone shows that they aren't music, such as "$1 Wing Mondays", and headings
 * that the model takes for shows, such as "This Week's Lineup". The vetting step (vetting.ts) decides the rest.
 */
export function isNotAShow(name: string): boolean {
  // Gallery captions describe a scene, not an event; these already made it through earlier vetting.
  if (/^\s*(?:a |an |the )?(?:dj|musician|singer|band) (?:performing|playing|standing|spinning|mixing) (?:on|at|in|behind) (?:the |a |an )?(?:stage|restaurant|bar|venue|club|booth|floor)\b/i.test(name)) return true;
  // Explicit spoken-word nights are not music open mics. Mixed programs with named music can stay.
  if (/\b(?:poets?|poetry|spoken[- ]word|literary reading)\b/i.test(name) &&
      !/\b(?:live music|live band|jazz|djs?|concert|karaoke|musical performance|songwriters?|music open mic|orchestra)\b/i.test(name)) return true;
  if (/\b(?:music bingo|livestream watch party|live stream watch party|livestream screening)\b/i.test(name)) return true;
  if (NOT_MUSIC.test(name) && !SAYS_MUSIC.test(name)) return true;
  // Something to book, such as "1 Hour Kids Package" at a karaoke bar.
  if (/^\W*(?:[\w$-]+ ){1,4}packages?\W*$/i.test(name)) return true;
  return /^\s*(?:this week['’]?s? line-?up|open for (?:cocktails|drinks|dinner|brunch|lunch)|closed\b.*|family bowl|i want to see a show|see a show|open for bowling!?|vip bowling lane add[- ]on.*|rehearsal|(?:buy )?tickets?|.*\bwhen scheduled|game day|dj energy|.*\bwatch party)\s*$/i.test(name);
}

/** The day of a weekly night that its name gives, such as "Wednesday" for "Latin Wednesdays". */
export function weeklyDay(name: string): string | null {
  // These are bands.
  if (/\bhappy mondays\b|\bthe sundays\b/i.test(name)) return null;
  const days = new Set(
    [...name.matchAll(/\b((?:mon|tues|wednes|thurs|fri|satur|sun)day)s\b|\b(?:every|karaoke) ((?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/gi)].map((m) => (m[1] ?? m[2]).toLowerCase()),
  );
  return days.size === 1 ? [...days][0] : null;
}

/** A weekly night on the wrong day, such as "Friday Night Live Music" on a Wednesday. */
export function isWrongNight(name: string, date: string): boolean {
  const said = name.match(/^\s*(\w+day) (?:night|(?:artist )?showcase|open (?:decks|mic|jam))\b/i)?.[1] ?? weeklyDay(name);
  const night = WEEKDAYS.indexOf(said?.toLowerCase() ?? "");
  if (night < 0) return false;
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  // A set after midnight can carry the next day's date.
  return day !== night && day !== (night + 1) % 7;
}

/** Whether the site lists a show at all: not hidden, and really music on that date. */
export const isListed = (e: { event_name: string; date: string; hidden_reason: string | null }) =>
  !e.hidden_reason && !isNotAShow(e.event_name) && !isWrongNight(e.event_name, e.date);

// ── Sets ───────────────────────────────────────────────────────────────────────

/** Order within one night: a set at 00:30 comes after one at 22:00. */
const nightOrder = (t: string) => (t < "05:00" ? `1${t}` : `0${t}`);

/** All start times of one show, earliest first, without repeats. */
export function setTimes(...times: (string | null | undefined)[]): string[] {
  return [...new Set(times.filter((t): t is string => !!t))].sort((a, b) => nightOrder(a).localeCompare(nightOrder(b)));
}
