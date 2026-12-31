import { gateVariant } from "@/lib/gateExperiment";
import { addDaysISO, nycToday, nycTonight } from "@/lib/dates";
import { NEIGHBORHOODS } from "@api/_lib/neighborhoods";
import type { Filters } from "@/lib/shows";
import type { SortKey } from "@/lib/sorting";
import type { EventWithVenue } from "@/types";

/** What counts as a real person using the site. Loading a page does not. */
type HumanAction = "map" | "filter" | "show" | "ticket";

// Everything a visitor can do that we count. Each goes to Google Analytics under this name, if the visitor accepted it; the ones
// with a HumanAction also add to our own daily totals.
const ACTIONS = {
  use_map: "map",
  pick_venue: "map",
  pick_area: "filter",
  change_date: "filter",
  change_time: "filter",
  change_filters: "filter",
  change_sort: null,
  open_show: "show",
  open_venue: "show",
  open_tickets: "ticket",
  open_venue_listing: "ticket",
  search: null,
  search_empty: null,
  save_show: null,
  unsave_show: null,
  preview_interaction: null,
  add_calendar: null,
  picks_click: null,
  share_show: null,
  get_directions: null,
  listen: null,
  vote_right: null,
  vote_wrong: null,
  report_listing: null,
  send_feedback: null,
  start_sign_in: null,
} satisfies Record<string, HumanAction | null>;

export type VisitorAction = keyof typeof ACTIONS;

/** Things that happen to the visitor rather than something they press: places to get stuck, and how a sign-in ended. */
export type Sight =
  | "no_shows" | "no_matches" | "load_error" | "sign_in_needed" | "gate_exposure"
  | "finish_sign_in" | "sign_in_failed" | "sign_in_cancelled" | "account_created"
  | "picks_impression" | "results_presented" | "view_show";

type AuthState = "guest" | "signed_in" | "unknown";
export type ExperimentVariant = "control" | "preview" | "tonight_only" | "preview_first";

type Screen = "map" | "tonight" | "week" | "search" | "saved" | "picks" | "event" | "venue" | "venues" | "worth" | "guide" | "feedback" | "privacy" | "other";
type LinkKind = "ticket" | "event_source" | "venue_site";
export interface AnalyticsDetails {
  origin_screen?: Screen;
  event_id?: string;
  venue_id?: string;
  day_offset?: number;
  area?: string;
  genre?: string;
  filter_category?: string;
  sort_by?: SortKey;
  result_count?: number;
  preview_shown?: number;
  auth_state?: AuthState;
  experiment_variant?: ExperimentVariant;
  link_kind?: LinkKind;
  query_length?: number;
  action_type?: string;
  activated_after_ms?: number;
}

// Restrict the payload to public identifiers, known neighborhood/genre/filter names, and numeric counts.
// No visitor ID, search text, account details, actual location coordinates, URLs, or free-form data.
const knownAreas = new Set(Object.values(NEIGHBORHOODS).flatMap((names) => [...Object.keys(names), ...Object.values(names)]));
const genres = new Set(["jazz", "blues", "rock", "metal", "pop", "electronic", "hip_hop", "rnb_soul", "latin", "folk_country", "classical", "global", "unknown"]);
const filterCategories = new Set(["area", "genre", "price", "time", "multiple", "none"]);
const sorts = new Set<SortKey>(["time", "distance", "price", "name"]);
const screens = new Set<Screen>(["map", "tonight", "week", "search", "saved", "picks", "event", "venue", "venues", "worth", "guide", "feedback", "privacy", "other"]);
const variants = new Set<ExperimentVariant>(["control", "preview", "tonight_only", "preview_first"]);
const authStates = new Set<AuthState>(["guest", "signed_in", "unknown"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bounded = (n: unknown, min: number, max: number) => typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;

let authState: AuthState = "guest";
let experimentVariant: ExperimentVariant | undefined = gateVariant();
export const setAnalyticsAuthState = (state: AuthState) => { authState = state; };
export const setAnalyticsExperimentVariant = (variant: ExperimentVariant) => { if (variants.has(variant)) experimentVariant = variant; };

export function screenAnalytics(path = window.location.pathname): AnalyticsDetails {
  const first = path.split("/")[1];
  const origin_screen: Screen = path === "/" ? "map" : first === "worth-going-out" ? "worth" :
    screens.has(first as Screen) ? first as Screen : /^(live-music|open-mics|jam-sessions|open-mics-and-jams|jazz)$/.test(first) ? "guide" : "other";
  return { origin_screen };
}

export function dayAnalytics(date: string): AnalyticsDetails {
  const offset = Math.round((Date.parse(date) - Date.parse(nycTonight())) / 86_400_000);
  return bounded(offset, -365, 365) ? { day_offset: offset } : {};
}

export function showAnalytics(show: Pick<EventWithVenue, "id" | "venue_id" | "date" | "genres" | "venues">): AnalyticsDetails {
  return {
    event_id: show.id, venue_id: show.venue_id, area: show.venues.neighborhood ? Object.values(NEIGHBORHOODS).map((names) => names[show.venues.neighborhood!]).find(Boolean) : undefined,
    genre: show.genres?.[0] ?? "unknown", ...dayAnalytics(show.date),
  };
}

export function filterAnalytics(filters: Filters): AnalyticsDetails {
  const chosen = [filters.areas.length && "area", filters.styles.length && "genre", filters.prices.length && "price"].filter(Boolean);
  return { filter_category: chosen.length > 1 ? "multiple" : String(chosen[0] || "none"), area: filters.areas.length === 1 ? filters.areas[0] : undefined };
}

/** Classify only known ticket-host links as tickets; a listing mentioning tickets is not necessarily one. */
export function listingAnalytics(source: string | null, venueWebsite: string | null): LinkKind {
  if (!source || source === venueWebsite) return "venue_site";
  try {
    const { hostname, pathname } = new URL(source);
    const providers = ["dice.fm", "eventbrite.com", "ticketmaster.com", "ticketweb.com", "axs.com", "seetickets.us", "tixr.com", "ra.co", "posh.vip"];
    // Organizer profiles, provider homepages and search pages are not direct tickets.
    if (providers.some((host) => hostname === host || hostname.endsWith("." + host))
      && /\/(event|events|e|tickets|ticket|shows)\/[^/]+/i.test(pathname)) return "ticket";
  } catch { /* malformed source isn't a confirmed ticket URL */ }
  return "event_source";
}

type Params = Record<string, string | number>;
export function analyticsParams(details: AnalyticsDetails = {}): Params {
  const values = { ...screenAnalytics(), auth_state: authState, experiment_variant: experimentVariant, ...details };
  const result: Params = {};
  if (values.origin_screen && screens.has(values.origin_screen)) result.origin_screen = values.origin_screen;
  if (values.auth_state && authStates.has(values.auth_state)) result.auth_state = values.auth_state;
  if (values.experiment_variant && variants.has(values.experiment_variant)) result.experiment_variant = values.experiment_variant;
  if (values.event_id && UUID.test(values.event_id)) result.event_id = values.event_id;
  if (values.venue_id && UUID.test(values.venue_id)) result.venue_id = values.venue_id;
  if (values.area && knownAreas.has(values.area)) result.area = values.area;
  if (values.genre && genres.has(values.genre)) result.genre = values.genre;
  if (values.filter_category && filterCategories.has(values.filter_category)) result.filter_category = values.filter_category;
  if (values.sort_by && sorts.has(values.sort_by)) result.sort_by = values.sort_by;
  if (values.link_kind && ["ticket", "event_source", "venue_site"].includes(values.link_kind)) result.link_kind = values.link_kind;
  if (bounded(values.result_count, 0, 100_000)) result.result_count = values.result_count!;
  if (bounded(values.preview_shown, 0, 100_000)) result.preview_shown = values.preview_shown!;
  if (bounded(values.day_offset, -365, 365)) result.day_offset = values.day_offset!;
  if (bounded(values.query_length, 0, 1000)) result.query_length = values.query_length!;
  if (bounded(values.activated_after_ms, 0, 86_400_000)) result.activated_after_ms = values.activated_after_ms!;
  if (values.action_type && Object.prototype.hasOwnProperty.call(ACTIONS, values.action_type)) result.action_type = values.action_type;
  return result;
}

interface Visit {
  /** The last New York day this browser was counted, and what was counted then. */
  day: string;
  actions: HumanAction[];
  /** The first day it was counted. Missing in browsers counted before this was kept. */
  first?: string;
  /** Whether its return within a week has been counted. */
  back?: boolean;
}

// Kept in this browser, never sent anywhere.
const VISIT_KEY = "backstagemap_visit";
// Set by opening the site with ?count=off, so the owner's own devices aren't counted.
const OPT_OUT_KEY = "backstagemap_dont_count";
const RETURN_DAYS = 7;

// Previews and local copies can share the live database, so only the real site counts.
const COUNTED_HOSTS = (import.meta.env.VITE_COUNTED_HOSTS ?? "www.backstagemap.com,backstagemap.com").split(",");

/** gtag is there only while Google Analytics is on for this visitor: see consent.ts. */
type AnalyticsWindow = Window & { gtag?: (...args: unknown[]) => void; clarity?: (...args: unknown[]) => void };
const w = window as AnalyticsWindow;
/** Returns whether a consented tag actually received an event. */
function analyticsEvent(name: string, details: AnalyticsDetails = {}, sink?: "google" | "clarity") {
  if (!isCounted() || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return false;
  const params = analyticsParams(details);
  if (sink !== "clarity") w.gtag?.("event", name, params);
  // Clarity is only installed after recording consent. Never send event IDs or other high-cardinality
  // data to it; bounded categorical tags permit segmentation of consented session recordings.
  if (w.clarity && sink !== "google") {
    for (const key of ["origin_screen", "auth_state", "experiment_variant"]) {
      if (typeof params[key] === "string") w.clarity("set", key, params[key]);
    }
    const campaign = campaignVisit()?.campaign;
    if (campaign) w.clarity("set", "campaign", campaign);
    w.clarity("event", name);
  }
  return !!(w.gtag || w.clarity);
}

// Time to first successful value action, once per tab/session (30 minutes inactivity starts a new
// measurement window). Only store this after a consented tag exists; never backfill denied activity.
const ACTIVATION_KEY = "backstagemap_activation";
const IDLE_MS = 30 * 60_000;
type ActivationWindow = { began: number; last: number; activated: boolean };
type ActivationSession = { google?: ActivationWindow; clarity?: ActivationWindow };
function activationSession(): ActivationSession {
  const now = Date.now();
  const before = JSON.parse(sessionStorage.getItem(ACTIVATION_KEY) ?? "{}") as ActivationSession;
  const next: ActivationSession = {};
  for (const sink of ["google", "clarity"] as const) {
    if (!(sink === "google" ? w.gtag : w.clarity)) continue;
    const previous = before[sink];
    next[sink] = !previous || now - previous.last > IDLE_MS || now < previous.last
      ? { began: now, last: now, activated: false }
      : { ...previous, last: now };
  }
  return next;
}
export function startAnalyticsSession() {
  try {
    if (isCounted() && (w.gtag || w.clarity)) sessionStorage.setItem(ACTIVATION_KEY, JSON.stringify(activationSession()));
  } catch { /* no persistent session when storage is blocked */ }
}
const MEANINGFUL = new Set<VisitorAction>(["save_show", "share_show", "get_directions", "open_venue_listing", "open_tickets"]);
function countActivation(action: VisitorAction, details: AnalyticsDetails) {
  if (!(w.gtag || w.clarity) || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
  const session = activationSession();
  if (MEANINGFUL.has(action)) {
    analyticsEvent("meaningful_action", { ...details, action_type: action });
    // Each tag has its own consent window. A Clarity-only activation must not suppress a later,
    // independently consented GA activation.
    for (const sink of ["google", "clarity"] as const) {
      const window = session[sink];
      if (!window || window.activated) continue;
      analyticsEvent("activated", { ...details, action_type: action, activated_after_ms: Math.min(Date.now() - window.began, 86_400_000) }, sink);
      window.activated = true;
    }
  }
  sessionStorage.setItem(ACTIVATION_KEY, JSON.stringify(session));
}

export function setCounted(counted: boolean) {
  if (counted) localStorage.removeItem(OPT_OUT_KEY);
  else {
    localStorage.setItem(OPT_OUT_KEY, "1");
    sessionStorage.removeItem(ACTIVATION_KEY);
    sessionStorage.removeItem(AD_KEY);
  }
}

/** Throws when storage is blocked. */
export function isCounted() {
  // Automated browsers say so in webdriver.
  return !import.meta.env.VITE_SAMPLE_DATA && COUNTED_HOSTS.includes(window.location.hostname) && !navigator.webdriver
    && new URLSearchParams(window.location.search).get("count") !== "off" && !localStorage.getItem(OPT_OUT_KEY);
}

function lastVisit(): Visit | null {
  try {
    const visit = JSON.parse(localStorage.getItem(VISIT_KEY) ?? "null");
    return typeof visit?.day === "string" && Array.isArray(visit.actions) ? visit : null;
  } catch {
    return null;
  }
}

/** Calls one of the database functions that only add to our own totals. */
export function addToTotals(fn: string, body: Record<string, unknown>) {
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    // Plain pages open shows with an ordinary link, which would cancel the request otherwise.
    keepalive: true,
  }).catch(() => {});
}

/** Adds to our own totals, at most once per action per day. */
function countOncePerDay(action: HumanAction) {
  const today = nycToday();
  const last = lastVisit();
  const visit: Visit = last?.day === today ? last : { ...(last ?? { first: today }), day: today, actions: [] };
  if (visit.actions.includes(action)) return;

  const isNewVisit = visit.actions.length === 0;
  const isFirst = !last;
  const daysSinceFirst =
    isNewVisit && visit.first && !visit.back
      ? Array.from({ length: RETURN_DAYS }, (_, i) => i + 1).find((n) => addDaysISO(visit.first!, n) === today)
      : undefined;

  localStorage.setItem(
    VISIT_KEY,
    JSON.stringify({ ...visit, actions: [...visit.actions, action], ...(daysSinceFirst && { back: true }) }),
  );
  addToTotals("record_human_action", { p_action: action, p_new_visit: isNewVisit });
  if (isFirst || daysSinceFirst) addToTotals("record_visitor", { p_days_since_first: daysSinceFirst ?? 0 });
}

type AdStep = "arrived" | "stayed_30s" | "stayed_2m" | "show" | "ticket" | "activated";

interface AdVisit {
  campaign: string;
  steps: AdStep[];
  /** How long the site has been in view. */
  seconds: number;
}

// Lasts until the tab closes, so the visit holds together across the plain pages and the app.
const AD_KEY = "backstagemap_ad_visit";
const STAYS: [number, AdStep][] = [
  [30, "stayed_30s"],
  [120, "stayed_2m"],
];

function campaignVisit(): AdVisit | null {
  return JSON.parse(sessionStorage.getItem(AD_KEY) ?? "null");
}

/** Adds to the ad totals, once per visit for each step. Does nothing on other visits. */
const CPC_CAMPAIGNS = new Set(["jams_test_1", "livemusic_test_1", "social_test_1"]);
export function campaignFor(tags: URLSearchParams): string | undefined {
  if (tags.get("utm_source") === "producthunt" && tags.get("utm_medium") === "referral" && tags.get("utm_campaign") === "launch") return "producthunt_launch";
  if (tags.get("utm_medium") === "cpc") {
    const campaign = tags.get("utm_campaign") ?? "";
    return CPC_CAMPAIGNS.has(campaign) ? campaign : "other";
  }
}
let adTimer: ReturnType<typeof setInterval> | undefined;
function countAdStep(step: AdStep) {
  const visit = campaignVisit();
  if (!visit || visit.steps.includes(step)) return;
  sessionStorage.setItem(AD_KEY, JSON.stringify({ ...visit, steps: [...visit.steps, step] }));
  addToTotals("record_ad_visit", { p_step: step, p_campaign: visit.campaign });
}

/** Call once as a page loads. Follows a visit that an ad started, without cookies or saying who it is. */
export function startAdVisit() {
  try {
    if (!isCounted()) return;
    const tags = new URLSearchParams(window.location.search);
    if (!campaignVisit()) {
      const campaign = campaignFor(tags);
      if (!campaign) return;
      sessionStorage.setItem(AD_KEY, JSON.stringify({ campaign, steps: [], seconds: 0 }));
    }
    countAdStep("arrived");
    if (adTimer) return;
    adTimer = setInterval(() => {
      const visit = campaignVisit();
      if (!isCounted() || !visit || visit.seconds >= STAYS[STAYS.length - 1][0]) {
        clearInterval(adTimer);
        adTimer = undefined;
        return;
      }
      if (document.visibilityState !== "visible") return;
      const seconds = visit.seconds + 1;
      sessionStorage.setItem(AD_KEY, JSON.stringify({ ...visit, seconds }));
      for (const [after, step] of STAYS) if (seconds >= after) countAdStep(step);
    }, 1000);
  } catch {
    // Storage is blocked: the visit can't be followed.
  }
}

let usedMap = false;

/**
 * Counts something the visitor did. Never call it from an effect or a timer, except for a
 * search, which counts once the typing stops.
 */
export function countHumanAction(action: VisitorAction, details: AnalyticsDetails = {}) {
  try {
    if (!isCounted()) return;
    const total = ACTIONS[action];
    // Clicks made by a script don't activate the page. A wheel zoom doesn't either, so the map
    // checks its own events instead.
    if (total !== "map" && navigator.userActivation?.hasBeenActive === false) return;
    // Every drag of the map would drown out the rest.
    if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) return;
    if (action !== "use_map" || !usedMap) analyticsEvent(action, details);
    if (action === "use_map") usedMap = true;
    if (action === "open_show" && screenAnalytics().origin_screen === "picks") analyticsEvent("picks_click", details);
    countActivation(action, details);
    if (total) countOncePerDay(total);
    if (total === "show" || total === "ticket") countAdStep(total);
    if (MEANINGFUL.has(action)) countAdStep("activated");
  } catch {
    // Storage is blocked: better to miss a visit than to count it on every action.
  }
}

/** Tells Google Analytics what happened to the visitor. Not proof of a person, so it never adds to our totals. */
export function countSight(sight: Sight, details: AnalyticsDetails = {}) {
  try {
    if (isCounted()) analyticsEvent(sight, details);
  } catch {
    // Storage is blocked, so we can't tell whether this browser opted out.
  }
}
