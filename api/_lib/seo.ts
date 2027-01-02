// Pure helpers that turn venue and event rows into crawlable HTML.
// Files under api/_lib are not deployed as functions (leading underscore).

import { isActuallyFree, labelFromName } from "./listingFacts.js";
import { addDays } from "./scrapeRules.js";
import { MINIMUM_SPEND_FIELDS } from "./showFields.js";
import { neighborhoodLabel } from "./topics.js";

export const SITE_URL = "https://www.backstagemap.com";
export const SITE_NAME = "BackstageMap";
export const OG_IMAGE = `${SITE_URL}/og-image.png`;

export interface SeoVenue {
  id: string;
  name: string;
  address: string;
  neighborhood: string | null;
  latitude: number;
  longitude: number;
  website_url?: string | null;
}

// No description on purpose: it can be the venue's own copyrighted text, so no page repeats it.
export const SEO_EVENT_FIELDS =
  "id, recurring_id, event_name, artist_name, date, time_start, time_end, later_times, event_type, genres, price_type, price_amount, source_url, hidden_reason" + MINIMUM_SPEND_FIELDS;

export interface SeoEvent {
  id: string;
  /** The same for every date of one event. */
  recurring_id?: string | null;
  event_name: string;
  artist_name: string | null;
  date: string; // YYYY-MM-DD
  time_start: string | null; // HH:MM[:SS]
  time_end: string | null;
  later_times?: string[] | null; // further sets the same day
  event_type: string;
  genres?: string[] | null;
  price_type: string | null; // null when the venue's page states no price
  price_amount: number | null;
  minimum_spend_required?: boolean | null;
  minimum_spend_amount?: number | null;
  source_url: string | null;
  hidden_reason?: string | null;
  venues: SeoVenue | null;
}

export interface PageMeta {
  title: string;
  description: string;
  canonical: string;
  jsonLd?: object;
  body: string;
  noindex?: boolean;
}

const EVENT_TYPE_LABEL: Record<string, string> = {
  live_band: "Live band",
  dj: "DJ night",
  open_mic: "Open mic",
  jam_session: "Jam session",
};

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function eventUrl(e: { id: string; event_name: string }): string {
  return `${SITE_URL}/event/${e.id}/${slugify(e.event_name)}`;
}

export function venueUrl(v: { id: string; name: string }): string {
  return `${SITE_URL}/venue/${v.id}/${slugify(v.name)}`;
}

export function truncate(s: string, max: number): string {
  const clean = s.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : clean.slice(0, max - 1).trimEnd() + "…";
}

export function formatDate(date: string): string {
  // Parse as a calendar date, not a UTC instant, so the day never shifts.
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatTime(t: string | null): string | null {
  if (!t) return null;
  const [hStr, mStr] = t.split(":");
  const h = Number(hStr);
  if (Number.isNaN(h)) return null;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return mStr && mStr !== "00" ? `${h12}:${mStr} ${suffix}` : `${h12} ${suffix}`;
}

function priceText(e: Pick<SeoEvent, "price_type" | "price_amount" | "minimum_spend_required" | "minimum_spend_amount">): string {
  if (e.minimum_spend_required || e.minimum_spend_amount) {
    const min = e.minimum_spend_amount == null ? "Purchase minimum" : `$${e.minimum_spend_amount} minimum`;
    return e.price_amount ? `$${e.price_amount} + ${min}` : min;
  }
  if (isActuallyFree(e)) return "Free";
  return e.price_amount != null ? `$${e.price_amount}` : "";
}

/** New York's UTC offset on a given date, such as "-05:00" in winter or "-04:00" in summer. */
export function nycOffset(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  // Noon UTC is safely inside the same New York calendar day.
  const name = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" })
    .formatToParts(new Date(Date.UTC(y, m - 1, d, 12)))
    .find((p) => p.type === "timeZoneName")?.value;
  const match = name?.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!match) return "-05:00";
  return `${match[1]}${match[2].padStart(2, "0")}:${match[3] ?? "00"}`;
}

/** ISO 8601 start with New York's offset, or just the date when no time is known. */
function isoDateTime(date: string, time: string | null): string {
  return time ? `${date}T${time.slice(0, 5)}${nycOffset(date)}` : date;
}

/** A show that ends after midnight ends on the next calendar day. */
function isoEnd(e: Pick<SeoEvent, "date" | "time_start" | "time_end">): string | null {
  if (!e.time_start || !e.time_end) return null;
  return isoDateTime(e.time_end > e.time_start ? e.date : addDays(e.date, 1), e.time_end);
}

function placeLd(v: SeoVenue) {
  return {
    "@type": "Place",
    name: v.name,
    address: {
      "@type": "PostalAddress",
      streetAddress: v.address,
      addressLocality: "New York",
      addressRegion: "NY",
      addressCountry: "US",
    },
    geo: { "@type": "GeoCoordinates", latitude: v.latitude, longitude: v.longitude },
  };
}

function eventLd(e: SeoEvent) {
  const ld: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "MusicEvent",
    name: e.event_name,
    startDate: isoDateTime(e.date, e.time_start),
    image: [OG_IMAGE],
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    url: eventUrl(e),
  };
  const end = isoEnd(e);
  if (end) ld.endDate = end;
  if (e.venues) {
    ld.location = placeLd(e.venues);
    ld.organizer = { "@type": "Organization", name: e.venues.name, url: e.venues.website_url ?? venueUrl(e.venues) };
  }
  if (e.artist_name) ld.performer = { "@type": "PerformingGroup", name: e.artist_name };
  if (isActuallyFree(e) || (!e.minimum_spend_required && e.price_amount != null)) {
    ld.offers = {
      "@type": "Offer",
      price: isActuallyFree(e) ? 0 : e.price_amount,
      priceCurrency: "USD",
      url: e.source_url ?? eventUrl(e),
    };
  }
  return ld;
}

/** Used by the raw HTML and by the app, so a search engine sees one title before and after JavaScript runs. */
export function eventTitle(e: Pick<SeoEvent, "event_name" | "date"> & { venues: { name: string } | null }): string {
  return truncate(`${e.event_name}${e.venues ? ` at ${e.venues.name}` : ""} · ${formatDate(e.date)} | ${SITE_NAME}`, 70);
}

export const HOME_TITLE = `${SITE_NAME}: live music in NYC, on a map`;

export function buildEventMeta(e: SeoEvent): PageMeta {
  const v = e.venues;
  const when = formatDate(e.date);
  const time = formatTime(e.time_start);
  const type = labelFromName(e.event_name) ?? EVENT_TYPE_LABEL[e.event_type] ?? "Live music";
  const where = v ? ` at ${v.name}` : "";
  const hood = v?.neighborhood ? `, ${neighborhoodLabel(v.neighborhood)}` : "";

  const description = truncate(
    `${type}${where}${hood} on ${when}${time ? ` at ${time}` : ""}.${priceText(e) ? ` ${priceText(e)}.` : ""} Find more live music in NYC on ${SITE_NAME}.`,
    160,
  );

  const details = [
    `<li>${escapeHtml(type)}</li>`,
    `<li>${escapeHtml(when)}${time ? ` · ${escapeHtml(time)}` : ""}</li>`,
    priceText(e) ? `<li>${escapeHtml(priceText(e))}</li>` : "",
    v ? `<li><a href="${venueUrl(v)}">${escapeHtml(v.name)}</a>, ${escapeHtml(v.address)}</li>` : "",
    e.artist_name ? `<li>Featuring ${escapeHtml(e.artist_name)}</li>` : "",
  ].join("");

  const body =
    `<main><h1>${escapeHtml(e.event_name)}</h1><ul>${details}</ul>` +
    `<p><a href="${SITE_URL}/">More live music in NYC</a></p></main>`;

  return { title: eventTitle(e), description, canonical: eventUrl(e), jsonLd: eventLd(e), body };
}

export function buildVenueLd(v: SeoVenue, upcoming: SeoEvent[]): object {
  return {
    "@context": "https://schema.org",
    ...placeLd(v),
    "@type": "MusicVenue",
    url: venueUrl(v),
    ...(upcoming.length > 0 ? { event: upcoming.slice(0, 30).map(eventLd) } : {}),
  };
}

/** Rewrites a built page (app.html or page.html) with page-specific tags and crawlable content. */
export function renderHtml(template: string, meta: PageMeta): string {
  const t = escapeHtml(meta.title);
  const d = escapeHtml(meta.description);
  // Escape "<" so a value can never close the script tag early.
  const ld = meta.jsonLd
    ? `<script type="application/ld+json">${JSON.stringify(meta.jsonLd).replace(/</g, "\\u003c")}</script>`
    : "";
  const extraHead =
    `<link rel="canonical" href="${meta.canonical}" />` +
    `<meta property="og:url" content="${meta.canonical}" />` +
    (meta.noindex ? `<meta name="robots" content="noindex" />` : "") +
    ld;

  return template
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${t}</title>`)
    .replace(/<meta name="description"[^>]*>/, () => `<meta name="description" content="${d}" />`)
    .replace(/<meta property="og:title"[^>]*>/, () => `<meta property="og:title" content="${t}" />`)
    .replace(/<meta property="og:description"[^>]*>/, () => `<meta property="og:description" content="${d}" />`)
    .replace("</head>", () => `${extraHead}</head>`)
    // In app.html, React's createRoot replaces this content on load, so users see the normal app.
    .replace('<div id="root"></div>', () => `<div id="root">${meta.body}</div>`);
}

export function buildSitemap(urls: { loc: string; lastmod?: string }[]): string {
  const items = urls
    .map(
      (u) =>
        `<url><loc>${escapeHtml(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}</url>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${items}</urlset>`;
}
