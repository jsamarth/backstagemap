// Pure helpers that decide a show's price, genre and type from words on the venue's page.
// The model quotes the page and this file reads the quote, so a guess never becomes "Free".

export const GENRES = [
  "jazz", "blues", "rock", "punk_metal", "indie", "pop", "electronic", "hip_hop", "rnb_soul", "latin",
  "folk_country", "classical", "global",
] as const;
export type Genre = (typeof GENRES)[number];

export type PriceType = "free" | "cover" | "ticketed";
export type Price = { price_type: PriceType | null; price_amount: number | null };
export type EventType = "live_band" | "dj" | "open_mic" | "jam_session";

const flat = (s: string) =>
  s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim();

/** Prepares a page once so many quotes can be checked against it. */
export const quotable = flat;

/** The quote in lowercase if it is really on the page, or null. `page` comes from quotable(). */
export function quoteOnPage(quote: string | null | undefined, page: string): string | null {
  const q = flat(quote ?? "");
  return q.length > 0 && page.includes(q) ? q : null;
}

// ── Price ──────────────────────────────────────────────────────────────────────

// "Free" that isn't about getting in, or only holds for part of the night.
const NOT_FREE_ENTRY =
  /\bfeel free\b|\b(?:smoke|gluten|sugar|fee|commission|hassle)[- ]free\b|\bfree (?:parking|wi-?fi|drinks?|food|pizza|shots?|popcorn|snacks|buffet|gifts?|shipping|before|until|till|for members)\b/g;
const MINIMUM = /\$\s?\d+(?:\.\d+)?[^.;,|]{0,30}\bmin(?:imum)?\b/g;
const AMOUNT = /(?:\$\s?|\bprice: )(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?/g;

/** Reads a price from the page's own words. No quote, or a quote that names no price, means unknown. */
export function priceFromQuote(quote: string | null, said: { type?: string | null; amount?: number | null }): Price {
  if (!quote) return { price_type: null, price_amount: null };
  const text = quote.replace(MINIMUM, " ").replace(NOT_FREE_ENTRY, " ");
  const amounts = [...text.matchAll(AMOUNT)].map((m) => Number(m[1].replace(/,/g, "") + (m[2] ?? ""))).filter((n) => n > 0 && n <= 10_000);
  if (amounts.length > 0) {
    const amount = said.amount != null && amounts.includes(said.amount) ? said.amount : Math.min(...amounts);
    const cover = said.type === "cover" || /\bcover\b|\bdoor\b/.test(text);
    return { price_type: cover ? "cover" : "ticketed", price_amount: amount };
  }
  if (/\bfree\b|\bno cover\b|\$\s?0\b|\bprice: 0(?:\.0+)?\b/.test(text)) return { price_type: "free", price_amount: null };
  if (/\bcover\b/.test(text)) return { price_type: "cover", price_amount: null };
  if (/\btickets?\b|\btix\b/.test(text)) return { price_type: "ticketed", price_amount: null };
  return { price_type: null, price_amount: null };
}

// ── Genre ──────────────────────────────────────────────────────────────────────

const GENRE_WORDS: Record<Genre, RegExp> = {
  jazz: /\bjazz|jazz\b|\bbebop\b|\bbig band\b|\bswing\b/i,
  blues: /\bblues\b/i,
  rock: /\brock\b|\bgrunge\b|\bshoegaze\b|\brockabilly\b/i,
  punk_metal: /\bpunk\b|\bmetal\b|\bhardcore\b|\bemo\b/i,
  indie: /\bindie\b|\bdream pop\b|\bbedroom pop\b/i,
  pop: /\bpop\b(?![- ]?up)|\bsynth-?pop\b/i,
  electronic:
    /\btechno\b|\b(?:deep|tech|acid|afro|chicago|progressive) house\b|\bhouse music\b|\belectronic(?:a)?\b|\bedm\b|\btrance\b|\bdisco\b|\bdrum (?:and|&|n) bass\b|\bdnb\b|\bdubstep\b/i,
  hip_hop: /\bhip[- ]?hop\b|\brap\b|\brapper\b/i,
  rnb_soul: /\br ?(?:&|and|n) ?b\b|\brnb\b|\bsoul\b|\bfunk\b|\bgospel\b|\bmotown\b/i,
  latin: /\blatin\b|\bsalsa\b|\bcumbia\b|\bbachata\b|\breggaeton\b|\bmerengue\b|\bbossa nova\b|\bsamba\b|\bflamenco\b|\btango\b|\bmariachi\b/i,
  folk_country: /\bfolk\b|\bcountry\b|\bbluegrass\b|\bamericana\b|\bhonky[- ]tonk\b|\bseisi[uú]n\b|\bsinger[- ]songwriters?\b/i,
  classical: /\bclassical\b|\bsymphon(?:y|ic)\b|\bstring quartet\b|\bchamber music\b|\bopera\b|\bphilharmonic\b/i,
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
  if (/\bopen decks\b/i.test(name)) return "dj";
  if (/\bkaraoke\b/i.test(name)) return "live_band";
  const text = `${name} | ${description ?? ""}`;
  return OPEN_MIC.test(text) || MAYBE_JAM.test(text) ? said : "live_band";
}

/** Karaoke without a band or a pianist isn't live music. */
export function isPlainKaraoke(name: string): boolean {
  return /\bkaraoke\b/i.test(name) && !/\b(?:live|band|piano)\b/i.test(name);
}

// ── Sets ───────────────────────────────────────────────────────────────────────

/** Order within one night: a set at 00:30 comes after one at 22:00. */
const nightOrder = (t: string) => (t < "05:00" ? `1${t}` : `0${t}`);

/** All start times of one show, earliest first, without repeats. */
export function setTimes(...times: (string | null | undefined)[]): string[] {
  return [...new Set(times.filter((t): t is string => !!t))].sort((a, b) => nightOrder(a).localeCompare(nightOrder(b)));
}
