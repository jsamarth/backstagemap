// Pages that are plain HTML for everyone: topic pages, venue pages, and the text behind the
// map on the homepage. Search engines and AI assistants read exactly what visitors see.
// Class names are Tailwind's; tailwind.config.ts scans this folder.

import { capPreviewRows } from "./previewShows.js";
import { labelFromName } from "./listingFacts.js";
import {
  HOME_TITLE,
  SITE_NAME,
  SITE_URL,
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
import {
  boroughOf,
  liveTopics,
  neighborhoodLabel,
  placeOf,
  sortShows,
  topicEvents,
  worthListing,
  type Topic,
} from "./topics.js";
import { byEvent, repeatsInWords } from "./eventDates.js";
import { hasEnded, startTimes } from "./nights.js";
import { SIGN_IN_ON } from "./signInOn.js";
import { addDays } from "./scrapeRules.js";
import { VENUES_TITLE, venuesByArea, type ListedVenue } from "./venueList.js";

/** A page stops adding days once it has this many shows, but always finishes the day. */
const ENOUGH_SHOWS = 80;
const HOME_SHOWS = 60;
/** A venue with this many shows in a day gets one row, so it doesn't fill the page. */
const GROUP_FROM = 4;
const WEEKS = { 2: "two", 4: "four" };

const TYPE_LABEL: Record<string, string> = {
  live_band: "Live band",
  dj: "DJ",
  open_mic: "Open mic / jam",
  jam_session: "Open mic / jam",
};

// ── Wording ──────────────────────────────────────────────────────────────────

/** Links stay on the same site, so a preview or test copy never sends people to the live one. */
const local = (url: string) => url.replace(SITE_URL, "") || "/";

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function joinAnd(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** "Friday, December 25" */
export function longDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** "Fri, Dec 25" */
const shortDate = (date: string) => formatDate(date).replace(/, \d{4}$/, "");

/** Short enough to stay on one line on a phone, like every heading below the first. */
function dayHeading(date: string, tonight: string): string {
  if (date === tonight) return `Tonight, ${shortDate(date)}`;
  if (date === addDays(tonight, 1)) return `Tomorrow, ${shortDate(date)}`;
  return longDate(date);
}

/** Up to three shows at different venues. Evening shows come first: they are what "tonight" means. */
function examples(events: SeoEvent[]): string {
  const seen = new Set<string>();
  const evening = (e: SeoEvent) => (e.time_start ?? "") >= "19:00";
  const picked = [...events.filter(evening), ...events.filter((e) => !evening(e))].filter((e) => {
    if (!e.venues || seen.has(e.venues.id)) return false;
    seen.add(e.venues.id);
    return true;
  });
  const named = picked.slice(0, 3).map((e) => {
    const time = formatTime(e.time_start);
    return `${truncate(e.event_name, 45)} at ${e.venues!.name}${time ? ` (${time})` : ""}`;
  });
  return joinAnd(named);
}

// ── Building blocks ──────────────────────────────────────────────────────────

// The same look as the app's pages (src/lib/ui.ts), so moving between the two feels like one site.
const LINK = "font-bold underline underline-offset-[3px]";
const H2 = "text-balance text-[22px] font-extrabold leading-none stretch-tight mt-10 mb-4 md:text-[34px]";
const CHIP = "inline-flex min-h-11 items-center border px-3.5 hover:bg-accent hover:text-accent-foreground";

/** `dates` are all coming dates of a show that repeats, for lists that name it once. */
const eventAnalyticsAttr = (e: SeoEvent) =>
  `data-event-id="${escapeHtml(e.id)}" data-date="${escapeHtml(e.date)}"${e.venues ? ` data-venue-id="${escapeHtml(e.venues.id)}" data-area="${escapeHtml(e.venues.neighborhood ?? "")}"` : ""}`;
const venueAnalyticsAttr = (v: SeoVenue) =>
  `data-venue-id="${escapeHtml(v.id)}" data-area="${escapeHtml(v.neighborhood ?? "")}"`;

function showRow(e: SeoEvent, withVenue: boolean, withDate = false, dates: SeoEvent[] = []): string {
  const v = e.venues;
  const time = startTimes(e).map(formatTime).join(" & ") || "Time TBA";
  const price = e.price_amount != null && e.price_amount > 0 ? `$${e.price_amount}` : "";
  const place = v?.neighborhood ? neighborhoodLabel(v.neighborhood) : "";
  return (
    `<li class="border-t py-3.5 md:grid md:grid-cols-[210px_minmax(0,1fr)] md:gap-x-5 md:py-4">` +
    `<p class="flex flex-wrap items-baseline gap-x-2 md:block">` +
    `<span class="text-xl font-extrabold leading-tight stretch-tight md:block md:text-2xl md:leading-none">${withDate ? `${escapeHtml(shortDate(e.date))}, ` : ""}${escapeHtml(time)}</span> ` +
    `<span class="text-sm text-muted-foreground">${escapeHtml(labelFromName(e.event_name) ?? TYPE_LABEL[e.event_type] ?? "Live music")}</span>` +
    (price ? ` <span class="ml-auto font-bold md:ml-2">${escapeHtml(price)}</span>` : "") +
    `</p>` +
    `<div class="min-w-0 [overflow-wrap:anywhere]">` +
    `<a data-count="open_show" ${eventAnalyticsAttr(e)} class="text-xl font-[750] leading-[1.22] stretch-snug hover:underline" href="${local(eventUrl(e))}">${escapeHtml(e.event_name)}</a>` +
    (withVenue && v
      ? `<p><a data-count="open_venue" ${venueAnalyticsAttr(v)} class="underline-offset-[3px] hover:underline" href="${local(venueUrl(v))}">${escapeHtml(v.name)}</a>${place ? `, ${escapeHtml(place)}` : ""}</p>`
      : "") +
    otherDates(e, dates) +
    `</div></li>`
  );
}

function otherDates(shown: SeoEvent, dates: SeoEvent[]): string {
  if (dates.length < 2) return "";
  const links = dates
    .filter((e) => e.id !== shown.id)
    .map((e) => `<li><a data-count="open_show" ${eventAnalyticsAttr(e)} class="inline-flex min-h-11 items-center ${LINK}" href="${local(eventUrl(e))}">${escapeHtml(shortDate(e.date))}</a></li>`);
  return (
    `<details><summary class="inline-flex min-h-11 cursor-pointer items-center underline underline-offset-[3px]">${escapeHtml(repeatsInWords(dates.map((e) => e.date)) || "Another set that day")}</summary>` +
    `<ul class="flex flex-wrap gap-x-4 pb-2">${links.join("")}</ul></details>`
  );
}

/** One row for a venue's many shows in a day. They stay in the page, one tap away. */
function venueRow(events: SeoEvent[]): string {
  const v = events[0].venues!;
  const time = formatTime(events[0].time_start);
  const area = v.neighborhood ? neighborhoodLabel(v.neighborhood) : "";
  return (
    `<li class="border-t py-3.5 md:grid md:grid-cols-[210px_minmax(0,1fr)] md:gap-x-5 md:py-4">` +
    `<p class="flex flex-wrap items-baseline gap-x-2 md:block">` +
    `<span class="text-xl font-extrabold leading-tight stretch-tight md:block md:text-2xl md:leading-none">${time ? `From ${time}` : "Time TBA"}</span> ` +
    `<span class="text-sm text-muted-foreground">${events.length} shows</span></p>` +
    `<div class="min-w-0 [overflow-wrap:anywhere]">` +
    `<a data-count="open_venue" ${venueAnalyticsAttr(v)} class="text-xl font-[750] leading-[1.22] stretch-snug hover:underline" href="${local(venueUrl(v))}">${escapeHtml(v.name)}</a>` +
    (area ? `<p>${escapeHtml(area)}</p>` : "") +
    `<details><summary class="inline-flex min-h-11 cursor-pointer items-center ${LINK}">See all ${events.length} shows</summary><ul class="space-y-2 pb-2">` +
    events
      .map((e) => {
        const at = formatTime(e.time_start);
        return `<li>${at ? `${at.replace(" ", "&nbsp;")}: ` : ""}<a data-count="open_show" ${eventAnalyticsAttr(e)} class="${LINK}" href="${local(eventUrl(e))}">${escapeHtml(e.event_name)}</a></li>`;
      })
      .join("") +
    `</ul></details></div></li>`
  );
}

/** A day's rows, with a busy venue's shows together where its first one would be. */
function dayRows(events: SeoEvent[]): string[] {
  return events.flatMap((e, i) => {
    const same = e.venues ? events.filter((o) => o.venues?.id === e.venues!.id) : [];
    if (same.length < GROUP_FROM) return [showRow(e, true)];
    return events.indexOf(same[0]) === i ? [venueRow(same)] : [];
  });
}

const showList = (rows: string[]) => `<ul class="border-b">${rows.join("")}</ul>`;

/** Topic pages list a show on each of its nights. A venue's page names it once, with its other dates. */
function byDay(shows: SeoEvent[], tonight: string, withVenue: boolean): string {
  const repeats = withVenue ? [] : byEvent(shows);
  const events = withVenue ? shows : repeats.map(([first]) => first);
  const onDay = (date: string) => {
    const day = events.filter((e) => e.date === date);
    return withVenue ? dayRows(day) : day.map((e) => showRow(e, false, false, repeats.find(([first]) => first === e)));
  };
  return [...new Set(events.map((e) => e.date))]
    .map(
      (date) =>
        `<section><h2 class="${H2}">${escapeHtml(dayHeading(date, tonight))}</h2>` +
        `${showList(onDay(date))}</section>`,
    )
    .join("");
}

function topicLinks(heading: string, topics: { topic: Topic; count: number }[]): string {
  if (topics.length === 0) return "";
  return (
    `<nav aria-label="${escapeHtml(heading)}"><h2 class="${H2}">${escapeHtml(heading)}</h2><ul class="flex flex-wrap gap-2">` +
    topics
      .map(({ topic }) => `<li><a class="${CHIP}" href="${topic.path}">${escapeHtml(topic.heading)}</a></li>`)
      .join("") +
    `</ul></nav>`
  );
}

const NAV = [
  ["/", "Map"],
  ["/tonight", "Tonight"],
  ["/week", "This week"],
  ["/open-mics-and-jams/nyc", "Open mics and jams"],
  ["/venues", "Venues"],
];

function page(content: string, mapHref = "/"): string {
  return (
    `<div class="min-h-screen bg-background font-body text-foreground">` +
    `<header class="flex items-center gap-4 border-b px-4 py-1.5 md:px-7 md:py-2">` +
    `<a href="/" class="flex min-h-11 items-center gap-2.5 text-lg font-bold"><img src="/logo-no-bg.png" alt="" width="32" height="32" class="size-8" />${SITE_NAME}</a>` +
    `<nav aria-label="Main" class="hidden gap-1 lg:flex">` +
    NAV.map(([href, label]) => `<a href="${href}" class="inline-flex min-h-11 items-center px-3 font-semibold hover:underline">${label}</a>`).join("") +
    `</nav>` +
    `<a href="${mapHref}" class="ml-auto inline-flex min-h-11 items-center bg-foreground px-4 font-bold text-background">Open the map</a>` +
    `</header>` +
    `<main class="max-w-[1240px] px-4 pb-12 pt-6 md:px-7 md:pt-8">${content}</main>` +
    `<footer class="space-y-3 bg-muted px-4 py-6 text-sm text-muted-foreground md:px-7">` +
    `<p class="max-w-[680px]">${SITE_NAME} is a free map of live music in New York City. Listings come from venues' own websites and are rechecked regularly, but they can change. Check with the venue before you go.</p>` +
    `<p><a class="${LINK}" href="/live-music/nyc">All live music</a> · <a class="${LINK}" href="/venues">All venues</a> · <a class="${LINK}" href="/?contact=listing">Correct or remove a listing</a> · <a class="${LINK}" href="/privacy">Privacy</a></p>` +
    // The same credit as in the map's About box, which these pages don't have.
    `<p>Venue locations from <a class="${LINK}" href="https://docs.overturemaps.org/attribution">Overture Maps</a>, © 2024 Foursquare Labs, Inc., and NYC Open Data</p>` +
    `</footer></div>`
  );
}

const h1 = (text: string) => `<h1 class="text-balance text-[clamp(40px,6.4vw,84px)] font-extrabold leading-[.95] tracking-[-.02em] stretch-tight">${escapeHtml(text)}</h1>`;
/** When a title needs two lines, it breaks before "in the East Village", never inside it. */
const topicH1 = (text: string) =>
  h1(text).replace(/ (in .+)<\/h1>$/, ' <span class="inline-block">$1</span></h1>');
/** Keeps "8 PM" and "December 25" whole when a line wraps. */
const unbroken = (html: string) =>
  html
    .replace(/(\d) (AM|PM)\b/g, "$1&nbsp;$2")
    .replace(/\b(January|February|March|April|May|June|July|August|September|October|November|December) (\d)/g, "$1&nbsp;$2");
const para = (text: string) => `<p class="mt-3 text-pretty text-[17px] md:text-lg">${unbroken(escapeHtml(text))}</p>`;

function listLd(name: string, url: string, events: SeoEvent[]) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name,
    url,
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: events.length,
      itemListElement: events.map((e, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: e.event_name,
        url: eventUrl(e),
      })),
    },
  };
}

// ── Topic pages ──────────────────────────────────────────────────────────────

/** Whole days from the start of the list, until there are enough shows. */
function firstDays(events: SeoEvent[]): SeoEvent[] {
  const last = events[ENOUGH_SHOWS - 1]?.date;
  return last ? events.filter((e) => e.date <= last) : events;
}

/** Short paragraphs. The first sentence answers the search, so it can be quoted on its own. */
function topicLead(topic: Topic, events: SeoEvent[], tonight: string): string[] {
  const { kind, place } = topic;
  const count = (n: number) => plural(n, kind.one, kind.many);
  if (topic.when === "weekend") {
    if (events.length === 0) return [`${SITE_NAME} has no shows listed in NYC this weekend yet.`];
    const days = [...new Set(events.map((e) => e.date))];
    const perDay = days.map((d) => `${events.filter((e) => e.date === d).length} on ${longDate(d)}`);
    return [`${SITE_NAME} lists ${count(events.length)} in NYC this weekend: ${joinAnd(perDay)}.`];
  }
  const tonights = events.filter((e) => e.date === tonight);
  if (tonights.length > 0) {
    const rest = events.length - tonights.length;
    return [
      `${SITE_NAME} lists ${count(tonights.length)} in ${place.name} tonight, ${longDate(tonight)}` +
        (rest > 0 ? `, and ${rest} more over the following ${WEEKS[kind.weeks]} weeks.` : "."),
      `On tonight: ${examples(tonights)}.`,
    ];
  }
  const none = `${SITE_NAME} has no upcoming ${kind.many} listed in ${place.name} tonight, ${longDate(tonight)}.`;
  if (events.length === 0) return [none];
  const next = events.filter((e) => e.date === events[0].date);
  return [none, `Next, on ${longDate(next[0].date)}: ${examples(next)}.`];
}

function busiestVenues(events: SeoEvent[]): string {
  const counts = new Map<string, { venue: SeoVenue; n: number }>();
  for (const { venues } of events) {
    if (!venues) continue;
    const entry = counts.get(venues.id) ?? { venue: venues, n: 0 };
    entry.n++;
    counts.set(venues.id, entry);
  }
  return [...counts.values()]
    .sort((a, b) => b.n - a.n || a.venue.name.localeCompare(b.venue.name))
    .slice(0, 8)
    .map(
      ({ venue, n }) =>
        `<li><a data-count="open_venue" ${venueAnalyticsAttr(venue)} class="${LINK}" href="${local(venueUrl(venue))}">${escapeHtml(venue.name)}</a>` +
        `${venue.neighborhood ? `, ${escapeHtml(neighborhoodLabel(venue.neighborhood))}` : ""}: ${plural(n, "show")}</li>`,
    )
    .join("");
}

function topicTitle(topic: Topic, tonight: string): string {
  const title = topic.when === "upcoming" ? `${topic.heading}: tonight and coming up` : topic.heading;
  const dated = topic.when === "tonight" ? `${title}, ${shortDate(tonight)}` : title;
  return `${dated} | ${SITE_NAME}`;
}

export function buildTopicPage(topic: Topic, upcoming: SeoEvent[], tonight: string, now: Date): PageMeta {
  const all = topicEvents(topic, upcoming, tonight);
  const events = all.filter((e) => !hasEnded(e, now));
  const shown = SIGN_IN_ON && topic.when !== "tonight" ? capPreviewRows(events, tonight) : firstDays(events);
  // Lead and venue counts can describe aggregate coverage; named upcoming examples must be public previews.
  const lead = SIGN_IN_ON && topic.when !== "tonight" && events.length > 0 && shown.length === 0
    ? [`${SITE_NAME} lists ${plural(events.length, topic.kind.one, topic.kind.many)} coming up in ${topic.place.name}. Sign in for the full calendar.`]
    : topicLead(topic, SIGN_IN_ON && !events.some((e) => e.date === tonight) && topic.when !== "weekend" ? shown : events, tonight);
  const canonical = `${SITE_URL}${topic.path}`;

  const live = liveTopics(upcoming, tonight).filter((t) => t.topic.path !== topic.path);
  const samePlace = live.filter((t) => t.topic.place === topic.place);
  const sameKind = live.filter((t) => t.topic.kind === topic.kind && t.topic.place !== topic.place);
  const venues = busiestVenues(events);
  const venueWindow = topic.when === "tonight" ? "tonight" : topic.when === "weekend" ? "this weekend" : `in the next ${WEEKS[topic.kind.weeks]} weeks`;

  const body = page(
    topicH1(topic.heading) +
      lead.map(para).join("") +
      (topic.kind.note ? para(topic.kind.note) : "") +
      byDay(shown, tonight, true) +
      (shown.length < events.length
        ? `<p class="mt-6">There are ${events.length - shown.length} more in the full calendar. <a class="${LINK}" href="/">See them on the map</a>${SIGN_IN_ON ? " with a free account" : ""}.</p>`
        : "") +
      (venues
        ? `<section><h2 class="${H2}">Busiest venues</h2><p class="mb-4">Most ${escapeHtml(topic.kind.many)} ${venueWindow}.</p><ul class="space-y-2">${venues}</ul></section>`
        : "") +
      topicLinks(topic.place.name.length <= 20 ? `More in ${topic.place.name}` : "More in this area", samePlace) +
      topicLinks(`${topic.kind.heading} in other areas`, sameKind),
  );

  return {
    title: topicTitle(topic, tonight),
    description: truncate(lead.join(" "), 160),
    canonical,
    jsonLd: listLd(topic.heading, canonical, shown),
    body,
    // Counts finished shows too, so a page doesn't leave search results late every night.
    noindex: !worthListing(all),
  };
}

// ── Venue pages ──────────────────────────────────────────────────────────────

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

export function buildVenuePage({ venue, upcoming, past, city, tonight, now }: VenuePageData): PageMeta {
  const sorted = sortShows(upcoming);
  const shows = sorted.filter((e) => !hasEnded(e, now));
  const visible = SIGN_IN_ON ? capPreviewRows(shows, tonight) : shows;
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

  const nearby = place
    ? (() => {
        const candidates = sortShows(city.filter((e) => e.venues && e.venues.id !== venue.id && !hasEnded(e, now) && place.keys!.includes(e.venues.neighborhood ?? "")));
        return (SIGN_IN_ON ? capPreviewRows(candidates, tonight) : candidates).slice(0, 6);
      })()
    : [];
  const topics = liveTopics(city, tonight).filter(
    ({ topic }) =>
      topic.path === "/live-music/tonight" ||
      (place && topic.place === place) ||
      (topic.place.slug === borough?.toLowerCase() && topic.kind.slug === "live-music"),
  );

  const website = venue.website_url && /^https?:\/\//i.test(venue.website_url) ? venue.website_url : null;
  const facts =
    `<dl class="mt-6 space-y-2">` +
    `<div><dt class="inline font-bold">Address: </dt><dd class="inline">${escapeHtml(venue.address.replace(/, USA$/, ""))}</dd></div>` +
    (area
      ? `<div><dt class="inline font-bold">Area: </dt><dd class="inline">${escapeHtml(area)}</dd></div>`
      : "") +
    (website
      ? `<div><dt class="inline font-bold">Website: </dt><dd class="inline"><a data-count="open_venue_listing" data-link-kind="venue_site" ${venueAnalyticsAttr(venue)} class="${LINK}" href="${escapeHtml(website)}" rel="noopener" target="_blank">${escapeHtml(new URL(website).hostname.replace(/^www\./, ""))}</a></dd></div>`
      : "") +
    `</dl>`;

  const usual = usualShows(shows);
  const body = page(
    h1(venue.name) +
      `<p class="mt-3 text-2xl font-extrabold leading-none stretch-tight">Upcoming live music</p>` +
      para(lead) +
      (usual ? para(usual) : "") +
      facts +
      byDay(visible, tonight, false) +
      (SIGN_IN_ON ? `<p class="mt-6"><a class="${LINK}" href="${local(venueUrl(venue))}?calendar=1">Unlock this venue's full lineup with a free account</a>.</p>` : "") +
      (recent.length > 0
        ? `<section><h2 class="${H2}">Recent shows</h2><ul class="space-y-2">` +
          recent.map((e) => `<li>${escapeHtml(e.event_name)}, ${escapeHtml(formatDate(e.date))}</li>`).join("") +
          `</ul></section>`
        : "") +
      (nearby.length > 0
        ? `<section><h2 class="${H2}">Nearby shows</h2><p class="mb-4">Coming up in ${escapeHtml(place!.name)}.</p>${showList(nearby.map((e) => showRow(e, true, true)))}</section>`
        : "") +
      topicLinks("More live music", topics),
    shows.length > 0 ? `${local(venueUrl(venue))}?map=1` : "/",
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

// ── All venues ───────────────────────────────────────────────────────────────

export function buildVenuesPage(venues: ListedVenue[], tonight: string): PageMeta {
  const boroughs = venuesByArea(venues);
  const lead =
    `${SITE_NAME} lists ${plural(venues.length, "live music venue")} in New York City with shows coming up` +
    (boroughs.length > 1 ? `: ${joinAnd(boroughs.map(({ borough, count }) => `${count} in ${borough === "Bronx" ? "the Bronx" : borough}`))}.` : ".");
  const canonical = `${SITE_URL}/venues`;
  const nextShow = (date: string) => (date === tonight ? "Tonight" : `Next: ${shortDate(date)}`);
  return {
    title: `${VENUES_TITLE} | ${SITE_NAME}`,
    description: truncate(lead, 160),
    canonical,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: VENUES_TITLE,
      url: canonical,
      mainEntity: {
        "@type": "ItemList",
        numberOfItems: venues.length,
        itemListElement: venues.map((v, i) => ({ "@type": "ListItem", position: i + 1, name: v.name, url: venueUrl(v) })),
      },
    },
    // The app replaces this as soon as it starts.
    body: page(
      h1("Venues") +
        para(lead) +
        boroughs
          .map(
            ({ borough, areas }) =>
              `<section><h2 class="${H2}">${escapeHtml(borough)}</h2>` +
              areas
                .map(
                  (area) =>
                    `<h3 class="mt-6 text-xl font-extrabold">${escapeHtml(area.name)}</h3><ul>` +
                    area.venues
                      .map((v) => `<li class="border-t py-2.5"><a class="font-bold hover:underline" href="${local(venueUrl(v))}">${escapeHtml(v.name)}</a> ${escapeHtml(nextShow(v.next))}</li>`)
                      .join("") +
                    `</ul>`,
                )
                .join("") +
              `</section>`,
          )
          .join(""),
    ),
  };
}

// ── Homepage ─────────────────────────────────────────────────────────────────

export function buildHomePage(upcoming: SeoEvent[], tonight: string, now: Date): PageMeta {
  const tonights = sortShows(upcoming.filter((e) => e.date === tonight && !e.hidden_reason && !hasEnded(e, now)));
  const lead =
    tonights.length > 0
      ? `${SITE_NAME} is a free map of live music in New York City, made for finding what's on at the small spots in your neighborhood. It lists ${plural(tonights.length, "show")} tonight, ${longDate(tonight)}: ${examples(tonights)}${tonights.length > 3 ? " and more" : ""}.`
      : `${SITE_NAME} is a free map of live music in New York City: live bands, DJ nights, open mics and jam sessions.`;
  return {
    title: HOME_TITLE,
    description: "Find live music in NYC tonight, from small rooms to big stages: live bands, DJ nights, open mics and jam sessions on one free map.",
    canonical: `${SITE_URL}/`,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: SITE_NAME,
      alternateName: "Backstage Map",
      url: `${SITE_URL}/`,
      publisher: { "@type": "Organization", name: SITE_NAME, url: `${SITE_URL}/`, logo: `${SITE_URL}/logo.png` },
    },
    // The app replaces this as soon as it starts.
    body: page(
      h1("Live music in New York City") +
        para(lead) +
        byDay(tonights.slice(0, HOME_SHOWS), tonight, true) +
        topicLinks("Browse live music", liveTopics(upcoming, tonight)),
    ),
  };
}
