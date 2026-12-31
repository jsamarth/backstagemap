// A venue's own page: plain HTML for everyone, like the other pages in pages.ts. The next show, the
// streets around the venue, its week, and what is on within a walk tonight. src/plainPage.ts draws the
// map and makes Save and Follow work.
//
// Sky blue marks one thing: the next show, tonight in the week, and this venue on the map. Yellow is
// only for free shows. No logos, flyers or photos of venues.

import { genreLabel, typeLabel } from "./discoveryFilters.js";
import { byEvent } from "./eventDates.js";
import { isActuallyFree } from "./listingFacts.js";
import { hasEnded, nightOrder, startTimes } from "./nights.js";
import {
  H2,
  LINK,
  byDay,
  eventAnalyticsAttr,
  h1,
  local,
  longDate,
  page,
  plural,
  shortDate,
  topicLinks,
  unbroken,
  venueAnalyticsAttr,
} from "./pages.js";
import { capPreviewRows, normalizeDiscoveryShow } from "./previewShows.js";
import { addDays } from "./scrapeRules.js";
import {
  SITE_NAME,
  buildVenueLd,
  escapeHtml,
  eventUrl,
  formatDate,
  formatTime,
  truncate,
  venueUrl,
  type PageMeta,
  type SeoEvent,
  type SeoVenue,
} from "./seo.js";
import { SIGN_IN_ON } from "./signInOn.js";
import { boroughOf, liveTopics, neighborhoodLabel, placeOf, sortShows } from "./topics.js";
import type { EventWithVenue } from "../../src/types/index.js";

/** Straight-line miles that still count as a walk. */
const WALK_MILES = 0.8;
const WALK_VENUES = 6;
const WALK_SHOWS = 9;
/** With this few nights in its week, a venue's page fills the week with its neighbors. */
const QUIET_NIGHTS = 2;
const WEEK = 7;

export interface VenuePageData {
  venue: SeoVenue;
  /** This venue's shows from tonight on. */
  upcoming: SeoEvent[];
  /** Its latest past shows, newest first. */
  past: SeoEvent[];
  /** Every venue's shows in the coming days, for what's nearby. */
  city: SeoEvent[];
  tonight: string;
  now: Date;
}

type Placed = SeoEvent & { venues: SeoVenue };

// ── Wording ──────────────────────────────────────────────────────────────────

/** What a venue mostly hosts, once there are enough shows to say. */
function usualShows(upcoming: SeoEvent[]): string {
  if (upcoming.length < 5) return "";
  const share = (type: string[]) => upcoming.filter((e) => type.includes(e.event_type)).length / upcoming.length;
  const what =
    share(["live_band"]) >= 0.7
      ? "Most of them are live bands."
      : share(["dj"]) >= 0.7
        ? "Most of them are DJ nights."
        : share(["open_mic", "jam_session"]) >= 0.7
          ? "Most of them are open mics or jam sessions."
          : "";
  const prices = upcoming.flatMap((e) => (e.price_amount ? [e.price_amount] : []));
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const cost =
    prices.length >= 3 ? ` Listed prices ${low === high ? `are $${low}` : `run from $${low} to $${high}`}.` : "";
  return `${what}${cost}`.trim();
}

/** Its type and genre, such as "Jam session, Jazz". "Live band" is a type, so it never stands in for a genre. */
function kind(e: SeoEvent): string {
  // The same genre as in the app, also for a show nobody has judged yet.
  const show = normalizeDiscoveryShow(e as EventWithVenue);
  return [typeLabel(show) ?? (e.event_type === "live_band" && !genreLabel(show) ? "Live band" : null), genreLabel(show)].filter(Boolean).join(", ");
}

const times = (e: SeoEvent) => startTimes(e).map(formatTime).join(" & ");
const price = (e: SeoEvent) => (e.price_amount != null && e.price_amount > 0 && !e.minimum_spend_required ? `$${e.price_amount}` : "");

function miles(a: SeoVenue, b: SeoVenue): number {
  const rad = Math.PI / 180;
  const x = (b.longitude - a.longitude) * rad * Math.cos(((a.latitude + b.latitude) / 2) * rad);
  return 3958.8 * Math.hypot(x, (b.latitude - a.latitude) * rad);
}
const away = (n: number) => (n < 0.1 ? "Steps away" : `${n.toFixed(1)} mi`);

/** Whether a show tonight has started. After midnight counts as the same night. */
function hasStarted(e: SeoEvent, tonight: string, now: Date): boolean {
  if (e.date !== tonight || !e.time_start) return false;
  const clock = now.toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" });
  return nightOrder(startTimes(e).at(-1)!) <= nightOrder(clock);
}

// ── Building blocks ──────────────────────────────────────────────────────────

const FREE = `<span class="inline-block whitespace-nowrap bg-accent px-2 py-0.5 text-[15px] font-bold leading-snug text-accent-foreground">Free</span>`;
const BIG_H2 = "text-balance font-extrabold leading-[1.04] stretch-tight text-[clamp(24px,7.6vw,31px)] md:text-[44px]";
const TINT = "bg-muted dark:bg-bar";
const SUB = "mt-1.5 text-pretty text-[17px] leading-snug text-muted-foreground md:text-[19px]";
const BUTTON = "inline-flex min-h-12 items-center justify-center gap-2 whitespace-nowrap border-[1.5px] px-5 font-bold";
const NAME = "font-[750] stretch-tight";

const showHref = (e: SeoEvent) => `data-count="open_show" ${eventAnalyticsAttr(e)} href="${local(eventUrl(e))}"`;
const venueHref = (v: SeoVenue) => `data-count="open_venue" ${venueAnalyticsAttr(v)} href="${local(venueUrl(v))}"`;
const directions = (v: SeoVenue) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${v.name}, ${v.address}`)}`;

/** Filled in by the class that plainPage.ts gives a saved show's button. */
const BOOKMARK = `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" class="flex-none"><path d="M6 3.5h12v17l-6-4.6-6 4.6z" fill="none" class="group-aria-pressed:fill-current" stroke="currentColor" stroke-width="2"/></svg>`;

/** Needs JavaScript, so it stays hidden without it. */
const saveIcon = (e: SeoEvent) =>
  `<button type="button" data-save="${escapeHtml(e.id)}" aria-pressed="false" aria-label="Save ${escapeHtml(e.event_name)}" class="needs-js group aria-busy:opacity-60 -my-1 inline-flex size-12 flex-none items-center justify-center">${BOOKMARK}</button>`;

const h2 = (text: string, sub = "") =>
  `<div class="mb-4 md:mb-6"><h2 class="${BIG_H2}">${escapeHtml(text)}</h2>${sub ? `<p class="${SUB}">${unbroken(escapeHtml(sub))}</p>` : ""}</div>`;

/** Roughly how wide a time is in the narrowest letters, in its own font size, so that every one fits its panel. */
const widthInEm = (text: string) => [...text].reduce((sum, c) => sum + (c === "M" ? 0.62 : c === ":" || c === " " || c === "," ? 0.22 : 0.46), 0);

function bigText(text: string): string {
  const fit = (96 / widthInEm(text)).toFixed(1);
  return (
    `<span class="block [container-type:inline-size]"><span class="block whitespace-nowrap pb-[.05em] text-[length:min(var(--fit),132px)] font-extrabold leading-[.8] tracking-[-.01em] stretch-narrow md:text-[length:min(var(--fit),208px)]" style="--fit:${fit}cqw">${escapeHtml(text)}</span></span>`
  );
}

// ── The next show, beside the map ────────────────────────────────────────────

function nextShow(shows: SeoEvent[], hasMore: boolean, tonight: string, now: Date): string {
  const small = (text: string) => `<p class="text-[17px] font-bold md:text-[19px]">${unbroken(escapeHtml(text))}</p>`;
  const note = (html: string) => `<p class="text-pretty leading-snug md:text-lg">${html}</p>`;
  if (shows.length === 0) {
    return (
      `<div class="space-y-3">${bigText(hasMore ? "Coming up" : "Nothing yet")}` +
      note(hasMore ? "Its next shows are more than a week away. They're in the full calendar." : "Nothing is listed here right now.") +
      `</div>`
    );
  }
  const next = shows.find((e) => !hasStarted(e, tonight, now)) ?? shows[0];
  const started = hasStarted(next, tonight, now);
  const isTonight = next.date === tonight;
  const time = formatTime(next.time_start);
  const label = !time ? (isTonight ? longDate(next.date) : "Next show") : started ? "Tonight, already started" : isTonight ? "Tonight" : `Next show: ${longDate(next.date)}`;
  const big = time ?? (isTonight ? "Tonight" : shortDate(next.date));

  const link = (e: SeoEvent) => `<a ${showHref(e)} class="font-semibold underline underline-offset-[3px]">${escapeHtml(e.event_name)}</a>`;
  const sameNight = shows.filter((e) => e.date === next.date && e !== next);
  const already = sameNight.find((e) => hasStarted(e, tonight, now));
  const then = sameNight.find((e) => e.time_start && !hasStarted(e, tonight, now) && nightOrder(e.time_start) >= nightOrder(next.time_start ?? ""));
  const later = startTimes(next).slice(1).map(formatTime);
  const notes = [
    !time && "The venue doesn't list a time, so check its website before you go.",
    later.length > 0 && !started && `Another set at ${later.join(" and ")}.`,
    then && `Then at ${formatTime(then.time_start)}: ${link(then)}`,
    !then && already && `Already on, since ${formatTime(already.time_start)}: ${link(already)}`,
  ].filter(Boolean);
  const facts = [kind(next), price(next)].filter(Boolean).join(". ");

  return (
    `<div class="space-y-3 md:space-y-4">${small(label)}${bigText(big)}` +
    `<div class="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">` +
    `<a ${showHref(next)} class="${NAME} text-[32px] leading-[1.05] [overflow-wrap:anywhere] hover:underline md:text-[42px]">${escapeHtml(next.event_name)}</a>` +
    `<span class="flex flex-wrap items-baseline gap-2 text-[17px] font-semibold md:text-[19px]">${facts ? `<span>${escapeHtml(facts)}${isActuallyFree(next) || price(next) ? "" : "."}</span>` : ""}${isActuallyFree(next) ? FREE : price(next) ? "" : "<span>Check venue for price</span>"}</span>` +
    `</div>${notes.map((n) => note(unbroken(n as string))).join("")}` +
    `<button type="button" data-save="${escapeHtml(next.id)}" aria-pressed="false" class="needs-js group aria-busy:opacity-60 ${BUTTON} border-black bg-black text-white">${BOOKMARK}<span data-label data-on="Saved" data-off="Save this show">Save this show</span></button></div>`
  );
}

function hero(venue: SeoVenue, website: string | null, areaHtml: string, next: string, pins: object[], hasShows: boolean): string {
  const credit = (href: string, name: string) => `<a href="${href}" target="_blank" rel="noopener">${name}</a>`;
  const onMap = `${local(venueUrl(venue))}?map=1`;
  return (
    `<div class="md:grid md:min-h-[600px] md:grid-cols-[minmax(0,52fr)_minmax(0,48fr)] xl:grid-cols-[660px_minmax(0,1fr)]">` +
    `<section aria-label="Next show" class="flex flex-col justify-between gap-6 bg-skyblue px-4 pb-6 pt-5 text-black [&_:focus-visible]:outline-black md:gap-8 md:px-7 md:py-8">` +
    `<div><p class="mb-2 leading-snug md:mb-3 md:text-[17px]">${areaHtml}</p>` +
    `<h1 class="text-balance text-[clamp(38px,12vw,47px)] font-extrabold leading-[.92] [overflow-wrap:anywhere] stretch-narrow md:text-[clamp(52px,5.8vw,74px)]">${escapeHtml(venue.name)}</h1>` +
    `<p class="mt-2 font-semibold">Upcoming live music</p></div>` +
    next +
    `<p class="flex flex-wrap gap-2"><a data-count="get_directions" ${venueAnalyticsAttr(venue)} class="${BUTTON} border-black" href="${escapeHtml(directions(venue))}" target="_blank" rel="noopener">Directions</a>` +
    (website
      ? `<a data-count="open_venue_listing" data-link-kind="venue_site" ${venueAnalyticsAttr(venue)} class="${BUTTON} border-black" href="${escapeHtml(website)}" target="_blank" rel="noopener">Venue website</a>`
      : "") +
    `</p></section>` +
    `<section aria-label="Where it is" class="relative h-[250px] overflow-hidden bg-[hsl(var(--land))] md:h-auto">` +
    `<div data-venue-map="${escapeHtml(JSON.stringify(pins))}" class="absolute inset-0"></div>` +
    `<a data-count="use_map" ${venueAnalyticsAttr(venue)} href="${hasShows ? onMap : "/"}" aria-label="Open ${escapeHtml(venue.name)} on the map" class="absolute inset-0 z-[2]"></a>` +
    `<p class="absolute bottom-0 right-0 z-[3] bg-background px-2 py-0.5 text-[11px] text-muted-foreground">© ${credit("https://www.openstreetmap.org/copyright", "OpenStreetMap")}, ${credit("https://www.openmaptiles.org/", "OpenMapTiles")}, ${credit("https://openfreemap.org", "OpenFreeMap")}</p>` +
    `</section></div>`
  );
}

// ── The week as a chart ──────────────────────────────────────────────────────

const weekday = (date: string, style: "short" | "long") => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: style, timeZone: "UTC" });

/** The heading of each day. `off` leaves columns free for the venues' names on a computer. */
function dayHeads(days: string[], named: boolean): string {
  return days
    .map(
      (d, i) =>
        `<p class="flex flex-col items-center gap-1 border-t-[5px] py-1.5 lg:flex-row lg:items-end lg:gap-2 lg:pb-3 lg:pt-2.5 ${i === 0 ? "border-skyblue" : "border-transparent"} ${named ? "lg:[grid-column:var(--wide)]" : ""}" style="grid-row:1;grid-column:${i + 1}${named ? `;--wide:${i + 2}` : ""}">` +
        `<span class="text-sm leading-none lg:order-2 lg:text-[17px] ${i === 0 ? "font-bold" : "font-semibold"}"><span class="lg:hidden">${weekday(d, "short")}</span><span class="max-lg:hidden">${i === 0 ? "Tonight" : weekday(d, "short")}</span></span>` +
        `<span class="text-[30px] font-extrabold leading-[.82] stretch-narrow lg:text-[56px]">${Number(d.slice(8))}</span></p>`,
    )
    .join("");
}

const FREE_DOT = `<span class="size-3 bg-accent ring-1 ring-foreground lg:hidden"></span><span class="sr-only lg:not-sr-only lg:contents">${FREE}</span>`;

/** One show on one night. On a phone there is only room for its time, so the name is there for screen readers. */
function nightCell(e: SeoEvent, place: string, withName: boolean, more = 0): string {
  const time = formatTime(e.time_start);
  const short = time ? time.replace(" PM", "").replace(" ", "") : "Show";
  return (
    `<a ${showHref(e)} class="${TINT} group flex min-h-[50px] min-w-0 flex-col items-center justify-center gap-1.5 py-1 lg:items-start lg:justify-start lg:p-3.5 ${place}">` +
    `<span class="${NAME} ${time ? "whitespace-nowrap lg:text-[25px]" : "lg:text-xl"} text-lg leading-none"><span aria-hidden="true" class="lg:hidden">${short}</span><span class="max-lg:sr-only">${time ?? "Time not listed"}</span></span>` +
    `<span class="max-lg:sr-only ${withName ? `${NAME} text-lg leading-[1.15]` : "sr-only"} [overflow-wrap:anywhere] group-hover:underline">${escapeHtml(truncate(e.event_name, 60))}</span>` +
    (isActuallyFree(e) ? FREE_DOT : "") +
    (more ? `<span class="text-[13px] leading-none lg:text-[15px]">+${more}<span class="max-lg:sr-only"> more</span></span>` : "") +
    `</a>`
  );
}

interface Run {
  shows: SeoEvent[];
  from: number;
  to: number;
}

/** The dates of each show, joined into one bar where it plays at the same time on nights in a row. */
function runs(shows: SeoEvent[], days: string[]): Run[] {
  return byEvent(shows).flatMap((dates) => {
    const found: Run[] = [];
    for (const e of dates) {
      const day = days.indexOf(e.date);
      const run = found.at(-1);
      if (run && run.to === day - 1 && run.shows[0].time_start === e.time_start) {
        run.shows.push(e);
        run.to = day;
      } else found.push({ shows: [e], from: day, to: day });
    }
    // Two nights in a row read better as two shows.
    return found.flatMap((r) => (r.shows.length > 2 ? [r] : r.shows.map((e, i) => ({ shows: [e], from: r.from + i, to: r.from + i }))));
  });
}

function ownWeek(shows: SeoEvent[], days: string[]): string {
  const all = runs(shows, days);
  const bars = all.filter((r) => r.shows.length > 1).sort((a, b) => b.shows.length - a.shows.length || a.from - b.from);
  const filled = days.map(() => 1);
  const cells: string[] = [];
  for (const { shows, from, to } of bars) {
    const row = Math.max(...filled.slice(from, to + 1)) + 1;
    filled.fill(row, from, to + 1);
    const [e] = shows;
    const every = shows.length === days.length ? ", every day this week" : "";
    cells.push(
      `<a ${showHref(e)} style="grid-column:${from + 1}/${to + 2};grid-row:${row}" class="${TINT} group flex min-h-12 min-w-0 items-baseline gap-3 p-3 lg:p-3.5">` +
        `<span class="${NAME} whitespace-nowrap text-[23px] leading-none lg:text-4xl">${formatTime(e.time_start) ?? ""}</span>` +
        `<span class="${NAME} min-w-0 text-xl leading-[1.15] [overflow-wrap:anywhere] group-hover:underline lg:text-[28px]">${escapeHtml(truncate(e.event_name, 70))}${every}</span>${isActuallyFree(e) ? FREE : ""}</a>`,
    );
  }
  for (const { shows, from } of sortRuns(all.filter((r) => r.shows.length === 1))) {
    const row = ++filled[from];
    cells.push(`<div class="grid min-w-0" style="grid-column:${from + 1};grid-row:${row}">${nightCell(shows[0], "", true)}</div>`);
  }
  return `<div class="grid grid-cols-7 gap-1 lg:gap-2">${dayHeads(days, false)}${cells.join("")}</div>`;
}

const sortRuns = (all: Run[]) => [...all].sort((a, b) => nightOrder(a.shows[0].time_start ?? "99").localeCompare(nightOrder(b.shows[0].time_start ?? "99")));

const FREE_KEY = `<p class="mt-3.5 flex items-center gap-2 text-muted-foreground lg:hidden"><span class="size-3 bg-accent ring-1 ring-foreground"></span>Free</p>`;

/** Several venues' week, one row each: this one first, then its closest neighbors. */
function sharedWeek(rows: { venue: SeoVenue; far: string; shows: SeoEvent[] }[], days: string[]): string {
  const body = rows.map(({ venue, far, shows }, i) => {
    // On a phone the name has a row of its own above the nights.
    const narrow = 2 + i * 2;
    const name =
      `<p style="--row:${2 + i};grid-row:${narrow}" class="col-span-7 pt-3 lg:col-span-1 lg:col-start-1 lg:flex lg:flex-col lg:justify-center lg:gap-1 lg:pr-3 lg:pt-0 lg:![grid-row:var(--row)]">` +
      (far === "Here"
        ? `<b class="lg:text-2xl lg:font-[750] lg:leading-[1.05] lg:stretch-tight">${escapeHtml(venue.name)}</b>`
        : `<a ${venueHref(venue)} class="font-bold hover:underline lg:text-2xl lg:font-[750] lg:leading-[1.05] lg:stretch-tight">${escapeHtml(venue.name)}</a>`) +
      `<span class="text-muted-foreground"><span class="lg:hidden">, </span>${far}</span></p>`;
    return (
      name +
      days
        .map((d, day) => {
          const on = shows.filter((e) => e.date === d);
          return (
            `<div style="--row:${2 + i};--col:${day + 2};grid-row:${narrow + 1};grid-column:${day + 1}" class="grid min-h-[50px] min-w-0 lg:min-h-[84px] lg:![grid-column:var(--col)] lg:![grid-row:var(--row)] ${on.length ? "" : "border border-soft"}">` +
            (on.length ? nightCell(on[0], "", false, on.length - 1) : "") +
            `</div>`
          );
        })
        .join("")
    );
  });
  const hasFree = rows.some((r) => r.shows.some((e) => isActuallyFree(e)));
  return `<div class="grid grid-cols-7 gap-1 lg:grid-cols-[190px_repeat(7,minmax(0,1fr))] lg:gap-2">${dayHeads(days, true).replace(/lg:\[grid-column:var\(--wide\)\]/g, "lg:![grid-column:var(--wide)]")}${body.join("")}</div>${hasFree ? FREE_KEY : ""}`;
}

// ── Tonight, on foot ─────────────────────────────────────────────────────────

/** `far` is empty when the list isn't about distance. */
function walkRow(e: Placed, far: string, dated: boolean): string {
  const here = far === "Here";
  const time = times(e) || (dated ? "Time not listed" : "Tonight");
  const facts = [kind(e), times(e) || dated ? "" : "time not listed", price(e)].filter(Boolean).join(", ");
  return (
    `<li class="-mx-4 grid grid-cols-[82px_minmax(0,1fr)_48px] items-start gap-2.5 border-t border-soft py-3.5 pl-4 pr-2 lg:grid-cols-[150px_minmax(0,1fr)_200px_110px_48px] lg:items-center lg:gap-5 lg:px-4 lg:py-4 ${here ? TINT : ""}">` +
    `<p class="${NAME} text-[21px] leading-[1.12] lg:text-[30px] lg:leading-none">${dated ? `<span class="block text-base font-semibold leading-tight">${escapeHtml(shortDate(e.date))}</span>` : ""}${unbroken(escapeHtml(time))}</p>` +
    `<div class="min-w-0 space-y-1 [overflow-wrap:anywhere]"><a ${showHref(e)} class="${NAME} block text-[21px] leading-[1.12] hover:underline lg:text-[28px] lg:leading-[1.1]">${escapeHtml(e.event_name)}</a>` +
    `<p class="text-[15px] leading-snug lg:text-[17px]">${here ? escapeHtml(e.venues.name) : `<a ${venueHref(e.venues)} class="underline-offset-[3px] hover:underline">${escapeHtml(e.venues.name)}</a>`}</p>` +
    `<p class="flex flex-wrap items-baseline gap-x-2 text-[15px] leading-snug text-muted-foreground lg:hidden"><span>${escapeHtml([facts, far].filter(Boolean).join(" · "))}</span>${isActuallyFree(e) ? FREE : ""}</p></div>` +
    `<p class="flex flex-wrap items-baseline gap-x-2 text-[17px] text-muted-foreground max-lg:hidden">${facts ? `<span>${escapeHtml(facts)}</span>` : ""}${isActuallyFree(e) ? FREE : ""}</p>` +
    `<p class="text-right text-[17px] font-bold max-lg:hidden">${escapeHtml(far)}</p>${saveIcon(e)}</li>`
  );
}

const rowList = (rows: string[]) => `<ul class="border-b border-soft">${rows.join("")}</ul>`;

// ── The rest of the page ─────────────────────────────────────────────────────

const followBox = (venue: SeoVenue) =>
  `<section class="needs-js flex flex-col gap-4 border-2 p-[18px] lg:flex-row lg:items-center lg:justify-between lg:gap-12 lg:p-8">` +
  `<div class="max-w-[760px]"><h2 class="${BIG_H2} max-md:text-[clamp(23px,7.2vw,28px)] md:text-[38px]">Don't miss a show</h2>` +
  `<p class="mt-2 text-pretty text-[17px] leading-snug lg:text-[19px]">Follow ${escapeHtml(venue.name)} and its next show will be first in the list when you open ${SITE_NAME} on this device.</p></div>` +
  `<button type="button" data-follow="${escapeHtml(venue.id)}" data-name="${escapeHtml(venue.name)}" ${venueAnalyticsAttr(venue)} aria-pressed="false" class="${BUTTON} flex-none border-foreground bg-foreground text-background aria-pressed:bg-background aria-pressed:text-foreground lg:min-h-14 lg:px-7 lg:text-lg"><span data-label data-on="Following" data-off="Follow this venue">Follow this venue</span></button></section>`;

/** How much else is on in the neighborhood, as two ways to keep looking. */
function areaTiles(area: string | null, venue: SeoVenue, city: SeoEvent[], tonight: string, now: Date): string {
  if (!area) return "";
  const tomorrow = addDays(tonight, 1);
  const here = city.filter((e) => e.venues?.neighborhood && neighborhoodLabel(e.venues.neighborhood) === area && !hasEnded(e, now));
  const tile = (date: string, when: string) => {
    const n = here.filter((e) => e.date === date).length;
    // The app draws this list, so there is nothing here for a search engine to follow.
    return n
      ? `<a data-count="use_map" ${venueAnalyticsAttr(venue)} rel="nofollow" href="/?areas=${encodeURIComponent(area)}&amp;night=${date}" class="${TINT} group flex flex-col items-start gap-2.5 px-3.5 py-4 md:flex-row md:items-center md:gap-6 md:px-7 md:py-6">` +
          `<span class="text-[76px] font-extrabold leading-[.8] stretch-narrow md:text-[120px]">${n}</span><span class="${NAME} text-xl leading-[1.12] group-hover:underline md:text-[30px]">${n === 1 ? "show" : "shows"} ${when} in ${escapeHtml(area)}</span></a>`
      : "";
  };
  const tiles = tile(tonight, "tonight") + tile(tomorrow, "tomorrow");
  return tiles && `<section>${h2("Keep looking around")}<div class="grid grid-cols-2 gap-2 md:gap-3">${tiles}</div></section>`;
}

export function buildVenuePage({ venue, upcoming, past, city, tonight, now }: VenuePageData): PageMeta {
  const sorted = sortShows(upcoming);
  const shows = sorted.filter((e) => !hasEnded(e, now));
  const cap = <T extends SeoEvent>(rows: T[]) => (SIGN_IN_ON ? capPreviewRows(rows, tonight) : rows);
  const visible = cap(shows);
  const recent = [...sorted.filter((e) => hasEnded(e, now)).reverse(), ...past].slice(0, 5);
  const hood = venue.neighborhood ? neighborhoodLabel(venue.neighborhood) : null;
  const borough = boroughOf(venue);
  const area = [hood, borough].filter((p, i, all) => p && all.indexOf(p) === i).join(", ");
  const place = placeOf(venue);

  const next = visible[0];
  const nextTime = next ? formatTime(next.time_start) : null;
  const last = shows.at(-1);
  const lead = next
    ? `${SITE_NAME} lists ${plural(byEvent(shows).length, "upcoming show")} at ${venue.name}` +
      `${last && last.date !== next.date ? `, from ${longDate(next.date)} to ${longDate(last.date)}` : ""}. ` +
      `${next.date === tonight ? "Tonight" : "Next up"}: ${truncate(next.event_name, 80)}` +
      `${next.date === tonight ? "" : ` on ${longDate(next.date)}`}${nextTime ? ` at ${nextTime}` : ""}.`
    : shows.length
      ? `${SITE_NAME} lists ${plural(byEvent(shows).length, "upcoming show")} at ${venue.name}. Sign in for the full calendar.`
      : `${SITE_NAME} has no upcoming shows listed at ${venue.name} right now. The venue's own website may have more.`;
  const usual = usualShows(shows);

  // What is close enough to walk to.
  const days = Array.from({ length: WEEK }, (_, i) => addDays(tonight, i));
  const far = new Map<string, number>();
  const close: Placed[] = [];
  for (const e of city) {
    if (!e.venues || e.venues.id === venue.id || e.date > days[WEEK - 1] || hasEnded(e, now)) continue;
    const distance = far.get(e.venues.id) ?? miles(venue, e.venues);
    far.set(e.venues.id, distance);
    if (distance <= WALK_MILES) close.push(e as Placed);
  }
  const closest = (rows: Placed[], n: number) => {
    const ids = [...new Set(rows.map((e) => e.venues.id))].sort((a, b) => far.get(a)! - far.get(b)! || a.localeCompare(b)).slice(0, n);
    return rows.filter((e) => ids.includes(e.venues.id));
  };
  const distanceTo = (v: SeoVenue) => (v.id === venue.id ? "Here" : away(far.get(v.id)!));

  const closeTonight = sortShows(closest(close.filter((e) => e.date === tonight), WALK_VENUES)) as Placed[];
  const ownTonight = visible.filter((e) => e.date === tonight).map((e) => ({ ...e, venues: venue }));
  const walk = closeTonight.length ? (sortShows([...ownTonight, ...closeTonight.slice(0, Math.max(4, WALK_SHOWS - ownTonight.length))]) as Placed[]) : [];
  const nearby =
    walk.length || !place
      ? []
      : (cap(sortShows(city.filter((e) => e.venues && e.venues.id !== venue.id && !hasEnded(e, now) && place.keys!.includes(e.venues.neighborhood ?? "")))) as Placed[]).slice(0, 6);

  const week = visible.filter((e) => days.includes(e.date));
  const isQuiet = new Set(week.map((e) => e.date)).size <= QUIET_NIGHTS;
  const neighbors = isQuiet ? (cap(sortShows(closest(close, 4))) as Placed[]) : [];
  const neighborVenues = [...new Map(neighbors.map((e) => [e.venues.id, e.venues])).values()].sort((a, b) => far.get(a.id)! - far.get(b.id)!);

  const pins = [
    { name: venue.name, at: [venue.longitude, venue.latitude], here: true },
    ...[...new Map([...closeTonight].reverse().map((e) => [e.venues.id, e])).values()].map((e) => ({
      name: truncate(e.venues.name, 26),
      at: [e.venues.longitude, e.venues.latitude],
      note: formatTime(e.time_start) ?? "Tonight",
    })),
  ];

  const topics = liveTopics(city, tonight).filter(
    ({ topic }) =>
      topic.path === "/live-music/tonight" ||
      (place && topic.place === place) ||
      (topic.place.slug === borough?.toLowerCase() && topic.kind.slug === "live-music"),
  );
  const areaTopic = topics.find(({ topic }) => topic.place === place && topic.kind.slug === "live-music" && topic.when === "upcoming")?.topic;
  const address = escapeHtml(venue.address.replace(/, USA$/, ""));
  const areaHtml =
    (area ? `${areaTopic ? `<a href="${areaTopic.path}" class="font-semibold underline underline-offset-4">${escapeHtml(area)}</a>` : `<span class="font-semibold">${escapeHtml(area)}</span>`}<br />` : "") + address;
  const website = venue.website_url && /^https?:\/\//i.test(venue.website_url) ? venue.website_url : null;

  const unlock = SIGN_IN_ON && shows.length
    ? `<p class="mt-5"><a class="${LINK} inline-flex min-h-11 items-center" href="${local(venueUrl(venue))}?calendar=1">Unlock this venue's full lineup with a free account</a></p>`
    : "";
  // Every show with its name, price and other dates, which the chart has no room for.
  const list =
    visible.length > 1
      ? `<details class="mt-4"${visible.some((e) => e.date > days[WEEK - 1]) ? " open" : ""}><summary class="${LINK} inline-flex min-h-11 cursor-pointer items-center">See these shows as a list</summary>${byDay(visible, tonight, false).replace(/<(\/?)h2\b/g, "<$1h3")}</details>`
      : "";
  const more = list + unlock;
  const walkSection = walk.length
    ? `<section>${h2("Tonight, on foot from here", "The closest shows, in the order they start.")}${rowList(walk.map((e) => walkRow(e, distanceTo(e.venues), false)))}</section>`
    : nearby.length
      ? `<section>${h2("Nearby shows", `Coming up in ${place!.name}.`)}${rowList(nearby.map((e) => walkRow(e, "", true)))}</section>`
      : "";
  const sharedRows = [
    ...(week.length ? [{ venue, far: "Here", shows: week }] : []),
    ...neighborVenues.map((v) => ({ venue: v, far: distanceTo(v), shows: neighbors.filter((e) => e.venues.id === v.id) as SeoEvent[] })),
  ];
  const weekSection = isQuiet
    ? (neighborVenues.length ? `<section>${h2("This week, close by", `The closest music to ${venue.name}, night by night.`)}${sharedWeek(sharedRows, days)}${more}</section>` : more && `<div>${more}</div>`)
    : `<section>${h2("This week here")}${ownWeek(week, days)}${more}</section>`;

  const facts = `<div class="max-w-[860px] space-y-1 text-pretty text-[17px] md:text-lg"><p>${unbroken(escapeHtml(lead))}</p>${usual ? `<p>${escapeHtml(usual)}</p>` : ""}</div>`;
  const sections = isQuiet ? [walkSection, followBox(venue), weekSection] : [weekSection, followBox(venue), walkSection];
  const body = page(
    `<div class="space-y-12 md:space-y-[76px]">${facts}` +
      sections.join("") +
      areaTiles(hood, venue, city, tonight, now) +
      (recent.length > 0
        ? `<section><h2 class="${H2} !mt-0">Recent shows</h2><ul class="space-y-2">` +
          recent.map((e) => `<li>${escapeHtml(e.event_name)}, ${escapeHtml(formatDate(e.date))}</li>`).join("") +
          `</ul></section>`
        : "") +
      topicLinks("More live music", topics) +
      `</div>`,
    {
      mapHref: shows.length > 0 ? `${local(venueUrl(venue))}?map=1` : "/",
      hero: hero(venue, website, areaHtml, nextShow(visible, shows.length > 0, tonight, now), pins, shows.length > 0),
    },
  );

  return {
    // Joined areas such as "Midtown / Times Square" are too long for a title.
    title: truncate(`${venue.name}: upcoming live music${hood ? ` in ${hood.split(" / ")[0]}` : ""}`, 70 - SITE_NAME.length - 3) + ` | ${SITE_NAME}`,
    description: truncate(lead, 160),
    canonical: venueUrl(venue),
    jsonLd: buildVenueLd(venue, visible),
    body,
  };
}
