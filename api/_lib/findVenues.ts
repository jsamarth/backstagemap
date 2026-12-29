// Finds places with music that we don't list yet. It goes through nycPlaces.json, which holds every
// open bar, club and music space in the city that has a website, a few at a time. A place is added
// only when its own site lists a coming music show and gives the address we have. From then on the
// scraper reads it like any other venue. It uses plain fetches only, never Firecrawl.
//
// nycPlaces.json comes from Overture Maps places, release 2026-12-16.0, whose terms allow storing it
// (https://docs.overturemaps.org/attribution), and never from Google. Each row is an Overture id, name,
// type, address, latitude, longitude, neighborhood and website. A few rows carry the id of a venue of
// ours that had no website. Left out: venues we had, those taken off at the owner's request
// (EXCLUDED_VENUES), and sites shared by several places, because their shows can't be placed.

import type { SupabaseClient } from "@supabase/supabase-js";
import type OpenAI from "openai";
import { fetchAll } from "./listings.js";
import { USER_AGENT, analyzeCalendar, fetchWithTimeout, findShowPages, openaiClient, withTimeout } from "./pipeline.js";
import places from "./nycPlaces.json" with { type: "json" };
import { forgetRobots, robotsAllow } from "./robots.js";
import { cleanEvents, nycToday, pageToText } from "./scrapeRules.js";
import { serviceClient } from "./supabase.js";
import { EXCLUDED_VENUES } from "./venueLocations.js";
import { placeCheck, type KnownVenue } from "./venueRules.js";
import { vetShows, type Candidate } from "./vetting.js";

const WORKFLOW = "find_venues";
/** Change it when nycPlaces.json changes, and the search starts from the top. */
export const LIST = "2026-12-29";
/** After the last place, wait this long and go through the list again: a bar can start having music. */
const AGAIN_AFTER_DAYS = 30;
const MIN_TEXT = 200;
const PLACE_TIMEOUT_MS = 100_000;

/** Samarth asked for these by name, and their music was checked by hand on their own sites. */
const ADD_ANYWAY = new Set(["c291e499-aa5b-4185-bb9d-74a64c32d800"]); // Casanara, 2026-12-29

export type Place = { id: string; name: string; type: string; address: string; latitude: number; longitude: number; neighborhood: string; url: string };

export const PLACES: Place[] = (places as [string, string, string, string, number, number, string, string][]).map(
  ([id, name, type, address, latitude, longitude, neighborhood, url]) => ({ id, name, type, address, latitude, longitude, neighborhood, url }),
);

/** Words without which a page has no music to list. Most sites stop here, before any model is asked. */
export const namesMusic = (text: string): boolean =>
  /\b(?:live (?:music|jazz|bands?|entertainment|performances?|piano|sets?)|jazz|djs?|dj'?d|karaoke|open mic|open decks|jam session|vinyl (?:night|sets?)|bands?|concerts?|quartet|trio|salsa night|dance party|house music|techno|singers?|songwriters?|musicians?|blues|bluegrass|cumbia|reggae|afrobeats?|mariachi)\b/i.test(text);

/** True when the page gives this street address, such as "983 Fulton Street" for "983 Fulton St". */
export function givesAddress(address: string, page: string): boolean {
  const street = address.split(",")[0].toLowerCase();
  const number = street.match(/^[\d-]+/)?.[0];
  const words = street.slice(number?.length ?? 0).match(/[a-z0-9]+/g) ?? [];
  const name = words.find((w) => !/^(?:[nsew]|north|south|east|west|the|saint|st|ave|avenue|street)$/.test(w)) ?? words[words.length - 1];
  if (!number || !name) return false;
  // "26" stands for "26th" too, and "Avenue A" keeps its letter.
  const ending = /^\d+(?:st|nd|rd|th)?$/.test(name) ? `${name.replace(/\D/g, "")}(?:st|nd|rd|th)?` : name;
  return new RegExp(`(?<![\\d-])${number}\\W+(?:[a-z]+\\W+){0,2}${ending}\\b`, "i").test(page);
}

type Read = { url: string; html: string; text: string };

async function read(url: string): Promise<Read | null> {
  try {
    if (!(await robotsAllow(url, USER_AGENT))) return null;
    const res = await fetchWithTimeout(
      url,
      { headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" }, redirect: "follow" },
      10_000,
    );
    if (new URL(res.url || url).origin !== new URL(url).origin && !(await robotsAllow(res.url, USER_AGENT))) return null;
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html")) return null;
    const html = (await res.text()).slice(0, 3_000_000);
    return { url: res.url || url, html, text: pageToText(html, res.url || url) };
  } catch {
    return null;
  }
}

/** Why a place was or wasn't added. "lead" names music but no coming show that we can read. */
export type Verdict = "added" | "unreadable" | "no music" | "lead" | "elsewhere";

/** Reads a place's own site and decides whether it has coming music shows. Changes nothing. */
export async function checkPlace(openai: OpenAI, place: Place, known: KnownVenue[], today: string): Promise<{ verdict: Verdict; shows: string[] }> {
  if (ADD_ANYWAY.has(place.id)) return { verdict: "added", shows: [] };
  const home = await read(place.url);
  if (!home) return { verdict: "unreadable", shows: [] };
  const more = (await Promise.all((await findShowPages(home.text, home.url)).map(read))).filter((p) => p !== null);
  const pages = [home, ...more];
  const text = pages.map((p) => `## Source: ${p.url}\n\n${p.text}`).join("\n\n---\n\n");
  if (text.length < MIN_TEXT) return { verdict: "unreadable", shows: [] };
  if (!namesMusic(text)) return { verdict: "no music", shows: [] };

  // Calendar pages first, because the model reads only so much.
  const ordered = [...more, home].map((p) => `## Source: ${p.url}\n\n${p.text}`).join("\n\n---\n\n");
  const isHere = placeCheck(place, [...known, place]);
  const events = cleanEvents(await analyzeCalendar(openai, place.name, ordered, today), today, ordered, { isHere });
  if (events.length === 0) return { verdict: "lead", shows: [] };
  const reasons = await vetShows(openai, place.name, events as Candidate[], ordered);
  const shows = events.filter((e) => !reasons.get(e.event_name)).map((e) => `${e.date} ${e.event_name}`);
  if (shows.length === 0) return { verdict: "no music", shows };

  if (!pages.some((p) => givesAddress(place.address, p.html))) {
    const contact = [...home.text.matchAll(/\((https?:\/\/[^\s)]+\/(?:contact|visit|location|about|info)[^\s)/]*)\/?\)/gi)].map((m) => m[1]);
    const contactPage = contact[0] ? await read(contact[0]) : null;
    if (!contactPage || !givesAddress(place.address, contactPage.html)) return { verdict: "elsewhere", shows };
  }
  return { verdict: "added", shows };
}

const site = (url: string) => new URL(url).hostname.toLowerCase().replace(/^www\./, "");

type SavedVenue = KnownVenue & { website_url: string | null };

/** Where the last run stopped, or null when the whole list was done lately. */
async function position(supabase: SupabaseClient, now: Date): Promise<number | null> {
  const { data, error } = await supabase
    .from("scrape_logs")
    .select("error, created_at")
    .eq("workflow", WORKFLOW)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(`Reading the last position failed: ${error.message}`);
  const last = data?.[0] as { error: string | null; created_at: string } | undefined;
  const at = last?.error?.match(/^list (\S+) next (\d+)/);
  if (!at || at[1] !== LIST) return 0;
  if (Number(at[2]) < PLACES.length) return Number(at[2]);
  return Date.parse(last!.created_at) < now.getTime() - AGAIN_AFTER_DAYS * 86_400_000 ? 0 : null;
}

export async function findVenues({ budgetMs, concurrency }: { budgetMs: number; concurrency: number }) {
  const began = Date.now();
  const supabase = serviceClient();
  const from = await position(supabase, new Date());
  if (from === null) return { done: true };

  const openai = openaiClient();
  const today = nycToday();
  forgetRobots();
  const saved = await fetchAll<SavedVenue>((a, b) => supabase.from("venues").select("id, name, address, website_url").order("id").range(a, b));
  const withSite = new Map(saved.filter((v) => v.website_url && URL.canParse(v.website_url)).map((v) => [v.id, v]));
  const sites = new Set([...withSite.values()].map((v) => site(v.website_url!)));
  const byId = new Set(saved.map((v) => v.id));
  const excluded = new Set(EXCLUDED_VENUES.flatMap((v) => [v.id, v.name.toLowerCase()]));

  const counts: Record<string, number> = {};
  const notes: Record<string, string[]> = {};
  let next = from;
  const worker = async () => {
    while (next < PLACES.length && Date.now() - began < budgetMs) {
      const place = PLACES[next++];
      const listedElsewhere = sites.has(site(place.url)) || excluded.has(place.id) || excluded.has(place.name.toLowerCase());
      // One of ours that had no website may only have a page on a social network, which we can't read.
      const hasSite = withSite.has(place.id) && !/(facebook|instagram)\.com$/.test(site(withSite.get(place.id)!.website_url!));
      if (listedElsewhere || hasSite) continue;
      let verdict: Verdict | "error";
      let shows: string[] = [];
      try {
        ({ verdict, shows } = await withTimeout(checkPlace(openai, place, saved, today), PLACE_TIMEOUT_MS, place.name));
        if (verdict === "added") {
          const { id, name, type, address, latitude, longitude, neighborhood, url } = place;
          const fresh = { scrape_status: "not_started", last_scraped_at: null, scrape_fail_count: 0, scrape_error: null };
          const { error } = byId.has(id)
            ? await supabase.from("venues").update({ website_url: url, ...fresh }).eq("id", id)
            : await supabase.from("venues").insert({ id, name, venue_type: type, address, latitude, longitude, neighborhood, website_url: url });
          if (error) throw new Error(error.message);
          sites.add(site(url));
        }
      } catch (err) {
        verdict = "error";
        console.warn(`[find-venues] ${place.name}: ${(err as Error).message}`);
      }
      counts[verdict] = (counts[verdict] ?? 0) + 1;
      if (verdict === "added" || verdict === "lead" || verdict === "elsewhere") {
        (notes[verdict] ??= []).push(`${place.name} ${place.url}${shows.length > 0 ? ` (${shows.length} shows)` : ""}`);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));

  // One row a run: the place to go on from, and what was found, for a person to look through.
  const summary = `list ${LIST} next ${next} of ${PLACES.length} | ${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(", ")}`;
  const found = ["added", "elsewhere", "lead"].flatMap((k) => (notes[k] ? [`${k}: ${notes[k].join("; ")}`] : []));
  const { error } = await supabase.from("scrape_logs").insert({ workflow: WORKFLOW, status: "success", error: [summary, ...found].join(" | ").slice(0, 12_000) });
  if (error) throw new Error(`Saving the position failed: ${error.message}`);
  return { from, next, of: PLACES.length, counts, notes, seconds: Math.round((Date.now() - began) / 1000) };
}
