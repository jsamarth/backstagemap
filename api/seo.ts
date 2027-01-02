import type { VercelRequest, VercelResponse } from "@vercel/node";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { comingShows } from "./_lib/listings.js";
import { tonightNyc } from "./_lib/nights.js";
import { buildHomePage, buildTopicPage, buildVenuesPage } from "./_lib/pages.js";
import { buildVenuePage } from "./_lib/venuePage.js";
import { SEO_EVENT_FIELDS, SITE_URL, buildEventMeta, eventUrl, renderHtml, type PageMeta, type SeoEvent } from "./_lib/seo.js";
import { SHARE_TAGS, idsForCode } from "./_lib/shareLinks.js";
import { VENUE_FIELDS, withShowFields } from "./_lib/showFields.js";
import { findTopic } from "./_lib/topics.js";
import { listingsClient } from "./_lib/supabase.js";
import { comingVenues } from "./_lib/venueList.js";

const supabase = listingsClient();

// Previews show made-up listings, which only the app knows about (see vite.config.ts).
const IS_SAMPLE = process.env.VERCEL_ENV === "preview" && process.env.LIVE_PREVIEW !== "1";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** app.html starts the map; page.html is a plain page. The build makes both (see vercel.json). */
type Template = "app.html" | "page.html";
const templates = new Map<Template, string>();

async function loadTemplate(name: Template, req: VercelRequest): Promise<string> {
  let html = templates.get(name);
  if (html) return html;
  try {
    // Bundled via "includeFiles" in vercel.json.
    html = await readFile(path.join(process.cwd(), "dist", name), "utf8");
  } catch {
    // Fallback: static files are served before rewrites, so this returns the built page.
    const res = await fetch(`https://${req.headers.host}/${name}`);
    if (!res.ok) throw new Error(`Template fetch failed: ${res.status}`);
    html = await res.text();
  }
  templates.set(name, html);
  return html;
}

async function eventPage(id: string): Promise<PageMeta | null> {
  return withShowFields(async (fields) => {
    const { data, error } = await supabase.from("shows").select(`${fields}, venues(${VENUE_FIELDS})`).eq("id", id).maybeSingle();
    if (error) throw error;
    return data && !data.hidden_reason ? buildEventMeta(data as unknown as SeoEvent) : null;
  }, SEO_EVENT_FIELDS);
}

/** The full address behind a short link (see shareLinks.ts), or null when its show is gone. */
async function sharedShow(code: string): Promise<string | null> {
  const ids = idsForCode(code);
  if (!ids) return null;
  const { data, error } = await supabase
    .from("events")
    .select("id, event_name")
    .gte("id", ids.from)
    .lte("id", ids.to)
    .is("hidden_reason", null)
    .limit(2);
  if (error) throw error;
  // Two shows with one code is next to impossible. Better to say it's gone than to open the wrong one.
  return data.length === 1 ? `${eventUrl(data[0]).replace(SITE_URL, "")}?${SHARE_TAGS}` : null;
}

async function venuePage(id: string, tonight: string, now: Date): Promise<PageMeta | null> {
  const { data: venue, error } = await supabase.from("venues").select(VENUE_FIELDS).eq("id", id).maybeSingle();
  if (error) throw error;
  if (!venue) return null;
  const shows = (past: boolean) => withShowFields(async (fields) => {
    const query = supabase.from("shows").select(fields).eq("venue_id", id).is("hidden_reason", null);
    const result = await (past ? query.lt("date", tonight).order("date", { ascending: false }).limit(5) : query.gte("date", tonight).order("date").limit(100));
    if (result.error) throw result.error;
    return result;
  }, SEO_EVENT_FIELDS);
  const [upcoming, past, city] = await Promise.all([
    shows(false),
    shows(true),
    comingShows(supabase, tonight),
  ]);
  if (upcoming.error) throw upcoming.error;
  const withVenue = (rows: unknown[] | null) => (rows as SeoEvent[] | null ?? []).map((e) => ({ ...e, venues: venue }));
  return buildVenuePage({ venue, upcoming: withVenue(upcoming.data), past: withVenue(past.data), city, tonight, now });
}

/** Seconds until the next quarter of an hour, when shows end and, at 3 AM, "tonight" does. */
const secondsToQuarter = (now: Date) => Math.ceil(900 - ((now.getTime() / 1000) % 900));

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const type = String(req.query.type ?? "");
  const id = String(req.query.id ?? "");
  const now = new Date();
  const tonight = tonightNyc(now);
  // "?map=1" opens a venue on the map instead of its page.
  const plain = !IS_SAMPLE && (type === "topic" || (type === "venue" && !req.query.map && !req.query.calendar));

  let template: string;
  try {
    template = await loadTemplate(plain ? "page.html" : "app.html", req);
  } catch (err) {
    console.error("[seo] template unavailable", err);
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).send("BackstageMap is having trouble. Please try again in a minute.");
  }

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  if (IS_SAMPLE) return res.status(200).send(template);

  let meta: PageMeta | null = null;
  try {
    if (type === "share") {
      const show = await sharedShow(id);
      if (show) {
        res.setHeader("Cache-Control", "public, s-maxage=3600");
        res.setHeader("Location", show);
        return res.status(302).send("");
      }
    } else if (type === "home") {
      meta = buildHomePage(await comingShows(supabase, tonight), tonight, now);
    } else if (type === "venues") {
      meta = buildVenuesPage(await comingVenues(supabase, tonight, now), tonight);
    } else if (type === "topic") {
      const topic = findTopic(String(req.query.kind ?? ""), String(req.query.place ?? ""));
      meta = topic ? buildTopicPage(topic, await comingShows(supabase, tonight), tonight, now) : null;
    } else if (UUID_RE.test(id)) {
      meta = type === "event" ? await eventPage(id) : type === "venue" ? await venuePage(id, tonight, now) : null;
    }
  } catch (err) {
    console.error("[seo] lookup failed", type, id, err);
    res.setHeader("Cache-Control", "no-store");
    // The app can still load the shows itself. A plain page can't, so say it's temporary.
    if (!plain) return res.status(200).send(template);
    return res.status(503).send(
      renderHtml(template, {
        title: "Shows didn't load | BackstageMap",
        description: "Please try again in a minute.",
        canonical: `${SITE_URL}/`,
        body: `<main class="px-4 py-12"><h1 class="text-4xl font-extrabold stretch-tight">Shows didn't load</h1><p class="mt-3">Please try again in a minute, or <a class="underline" href="/">open the map</a>.</p></main>`,
        noindex: true,
      }),
    );
  }

  if (!meta) {
    const notFound = await loadTemplate("app.html", req).catch(() => template);
    res.setHeader("Cache-Control", "public, s-maxage=300");
    return res.status(404).send(
      renderHtml(notFound, {
        title: "Not found | BackstageMap",
        description: "This page doesn't exist, or its listing is no longer available.",
        canonical: `${SITE_URL}/`,
        body: "",
        noindex: true,
      }),
    );
  }

  // Event pages, the homepage and the list of venues refresh in the background, so nobody waits for the
  // database. The app then replaces their lists with what is on now. The others are only a list of what is
  // still on, so they are never served past the next time a show can end.
  const quarter = `public, s-maxage=${secondsToQuarter(now)}`;
  res.setHeader(
    "Cache-Control",
    type === "event"
      ? "public, s-maxage=3600, stale-while-revalidate=86400"
      : type === "home" || type === "venues"
        ? `${quarter}, stale-while-revalidate=3600, stale-if-error=86400`
        : quarter,
  );
  return res.status(200).send(renderHtml(template, meta));
}
