import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  SITE_URL,
  buildEventMeta,
  buildVenueMeta,
  renderHtml,
  type PageMeta,
  type SeoEvent,
} from "./_lib/seo.js";

// Public, read-only client. Row-level security applies, same as the browser app.
const supabase = createClient(
  process.env.VITE_SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY!,
);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVENT_FIELDS =
  "id, event_name, artist_name, date, time_start, time_end, description, event_type, price_type, price_amount, source_url";
const VENUE_FIELDS = "id, name, address, neighborhood, latitude, longitude, website_url";

let cachedTemplate: string | null = null;

async function loadTemplate(req: VercelRequest): Promise<string> {
  if (cachedTemplate) return cachedTemplate;
  try {
    // Bundled via "includeFiles" in vercel.json.
    cachedTemplate = await readFile(path.join(process.cwd(), "dist", "index.html"), "utf8");
  } catch {
    // Fallback: static files are served before rewrites, so this returns the built shell.
    const res = await fetch(`https://${req.headers.host}/index.html`);
    if (!res.ok) throw new Error(`Template fetch failed: ${res.status}`);
    cachedTemplate = await res.text();
  }
  return cachedTemplate;
}

function todayNyc(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

async function eventPage(id: string): Promise<PageMeta | null> {
  const { data } = await supabase
    .from("events")
    .select(`${EVENT_FIELDS}, venues(${VENUE_FIELDS})`)
    .eq("id", id)
    .maybeSingle();
  return data ? buildEventMeta(data as unknown as SeoEvent) : null;
}

async function venuePage(id: string): Promise<PageMeta | null> {
  const { data: venue } = await supabase.from("venues").select(VENUE_FIELDS).eq("id", id).maybeSingle();
  if (!venue) return null;
  const { data: events } = await supabase
    .from("events")
    .select(EVENT_FIELDS)
    .eq("venue_id", id)
    .gte("date", todayNyc())
    .order("date", { ascending: true })
    .limit(30);
  return buildVenueMeta(venue, ((events ?? []) as unknown as SeoEvent[]).map((e) => ({ ...e, venues: venue })));
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const type = String(req.query.type ?? "");
  const id = String(req.query.id ?? "");

  let template: string;
  try {
    template = await loadTemplate(req);
  } catch (err) {
    console.error("[seo] template unavailable", err);
    return res.redirect(302, "/");
  }

  let meta: PageMeta | null = null;
  try {
    if (UUID_RE.test(id)) {
      meta = type === "event" ? await eventPage(id) : type === "venue" ? await venuePage(id) : null;
    }
  } catch (err) {
    // Never break the page for users: fall back to the plain app shell.
    console.error("[seo] lookup failed", type, id, err);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(template);
  }

  res.setHeader("Content-Type", "text/html; charset=utf-8");

  if (!meta) {
    const notFound = renderHtml(template, {
      title: "Not found | BackstageMap",
      description: "This listing is no longer available.",
      canonical: `${SITE_URL}/`,
      body: "",
      noindex: true,
    });
    res.setHeader("Cache-Control", "public, s-maxage=300");
    return res.status(404).send(notFound);
  }

  // Listings change daily; serve from the edge cache and refresh in the background.
  res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  return res.status(200).send(renderHtml(template, meta));
}
