import { addDaysISO, nycToday } from "@/lib/dates";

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
  open_show: "show",
  open_venue: "show",
  open_tickets: "ticket",
  search: null,
  search_empty: null,
  save_show: null,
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
export type Sight = "no_shows" | "no_matches" | "load_error" | "sign_in_needed" | "finish_sign_in" | "sign_in_failed";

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
type GoogleWindow = Window & { gtag?: (...args: unknown[]) => void };

export function setCounted(counted: boolean) {
  if (counted) localStorage.removeItem(OPT_OUT_KEY);
  else localStorage.setItem(OPT_OUT_KEY, "1");
}

/** Throws when storage is blocked. */
export function isCounted() {
  // Automated browsers say so in webdriver.
  return COUNTED_HOSTS.includes(window.location.hostname) && !navigator.webdriver && !localStorage.getItem(OPT_OUT_KEY);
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

type AdStep = "arrived" | "stayed_30s" | "stayed_2m" | "show" | "ticket";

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

function adVisit(): AdVisit | null {
  return JSON.parse(sessionStorage.getItem(AD_KEY) ?? "null");
}

/** Adds to the ad totals, once per visit for each step. Does nothing on other visits. */
function countAdStep(step: AdStep) {
  const visit = adVisit();
  if (!visit || visit.steps.includes(step)) return;
  sessionStorage.setItem(AD_KEY, JSON.stringify({ ...visit, steps: [...visit.steps, step] }));
  addToTotals("record_ad_visit", { p_step: step, p_campaign: visit.campaign });
}

/** Call once as a page loads. Follows a visit that an ad started, without cookies or saying who it is. */
export function startAdVisit() {
  try {
    if (!isCounted()) return;
    const tags = new URLSearchParams(window.location.search);
    if (!adVisit()) {
      if (tags.get("utm_medium") !== "cpc") return;
      sessionStorage.setItem(AD_KEY, JSON.stringify({ campaign: tags.get("utm_campaign") ?? "", steps: [], seconds: 0 }));
    }
    countAdStep("arrived");
    const timer = setInterval(() => {
      const visit = adVisit();
      if (!visit || visit.seconds >= STAYS[STAYS.length - 1][0]) return clearInterval(timer);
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
export function countHumanAction(action: VisitorAction, details?: Record<string, string>) {
  try {
    if (!isCounted()) return;
    const total = ACTIONS[action];
    // Clicks made by a script don't activate the page. A wheel zoom doesn't either, so the map
    // checks its own events instead.
    if (total !== "map" && navigator.userActivation?.hasBeenActive === false) return;
    // Every drag of the map would drown out the rest.
    if (action !== "use_map" || !usedMap) (window as GoogleWindow).gtag?.("event", action, details);
    if (action === "use_map") usedMap = true;
    if (total) countOncePerDay(total);
    if (total === "show" || total === "ticket") countAdStep(total);
  } catch {
    // Storage is blocked: better to miss a visit than to count it on every action.
  }
}

/** Tells Google Analytics what happened to the visitor. Not proof of a person, so it never adds to our totals. */
export function countSight(sight: Sight) {
  try {
    if (isCounted()) (window as GoogleWindow).gtag?.("event", sight);
  } catch {
    // Storage is blocked, so we can't tell whether this browser opted out.
  }
}
