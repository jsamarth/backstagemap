import { campaignFor, isCounted, screenAnalytics, startAnalyticsSession } from "@/lib/humanVisits";

/** What a visitor answered. Visitors in the US are only asked about recordings, so theirs has no analytics. */
export interface Choices {
  analytics?: boolean;
  recordings: boolean;
}

/** Google Analytics is always on, on until turned off, or off until accepted. Recordings always need a yes. */
export type AnalyticsRule = "always" | "opt-out" | "opt-in";

const US = "US PR GU VI AS MP UM".split(" ");
// The European Economic Area, the UK and Switzerland, with the territories that follow their rules.
const ASK_FIRST = (
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO " +
  "GB CH AX GF GP MQ RE YT MF SJ GI GG JE IM"
).split(" ");

/** A country we can't tell gets the strictest rule. */
export function ruleFor(country: string): AnalyticsRule {
  if (US.includes(country)) return "always";
  const known = /^[A-Z]{2}$/.test(country) && country !== "XX";
  return known && !ASK_FIRST.includes(country) ? "opt-out" : "opt-in";
}

let rule: Promise<AnalyticsRule> | undefined;
export function analyticsRule() {
  return (rule ??= fetch("/api/country")
    .then((res) => (res.ok ? res.text() : ""))
    .then(ruleFor, () => "opt-in" as const));
}

const CHOICES_KEY = "backstagemap_choices";
const GOOGLE_ID = import.meta.env.VITE_GA_MEASUREMENT_ID ?? "G-V19YG451YT";
// The Microsoft Clarity project that keeps the recordings. The tests use a made-up one.
const CLARITY_ID = import.meta.env.VITE_CLARITY_PROJECT ?? "zz9mr80oak";

type Queue = ((...args: unknown[]) => void) & { q?: unknown[][] };
type TagWindow = Window & { gtag?: Queue; dataLayer?: unknown[]; clarity?: Queue };
const w = window as TagWindow;

// An ad's tags sit in the address the visitor arrived on, and are gone once they move to another page.
const arrivedOn = new URLSearchParams(window.location.search);
const CAMPAIGN_KEY = "backstagemap_analytics_campaign";
const SAFE_SOURCES = new Set(["google", "producthunt", "share", "instagram", "facebook", "reddit", "newsletter"]);
const SAFE_MEDIA = new Set(["cpc", "referral", "link", "social", "email", "organic"]);

/** Never forward arbitrary UTM values (including search terms). Preserve known attribution across OAuth. */
export function campaignParams(tags: URLSearchParams = arrivedOn) {
  const source = tags.get("utm_source") ?? "";
  const medium = tags.get("utm_medium") ?? "";
  const campaign = campaignFor(tags);
  const filtered: Record<string, string> = {};
  if (SAFE_SOURCES.has(source)) filtered.campaign_source = source;
  if (SAFE_MEDIA.has(medium)) filtered.campaign_medium = medium;
  if (campaign) filtered.campaign_name = campaign === "producthunt_launch" ? "launch" : campaign;
  return filtered;
}

function savedCampaign() {
  try {
    const current = campaignParams();
    if (Object.keys(current).length) sessionStorage.setItem(CAMPAIGN_KEY, JSON.stringify(current));
    const saved = JSON.parse(sessionStorage.getItem(CAMPAIGN_KEY) ?? "{}");
    // Only known safe fields can be passed to GA even if sessionStorage was edited.
    return campaignParams(new URLSearchParams({
      utm_source: saved.campaign_source ?? "",
      utm_medium: saved.campaign_medium ?? "",
      utm_campaign: saved.campaign_name ?? "",
    }));
  } catch { return campaignParams(); }
}

let lastPage = "";
let previousPage = "";
/** Sanitized, explicit pageview: query-only changes do not count as new screens.
 * Disable GA4 Enhanced Measurement 'Page changes based on browser history events' in dashboard
 * before release to avoid double-counting with the explicit SPA pageviews. See launch analytics QA.
 */
export function recordPageView() {
  if (!w.gtag || !canAsk()) return;
  const path = window.location.pathname;
  const screen = screenAnalytics(path).origin_screen;
  // Public route IDs are okay. Strip query/hash (including OAuth codes), and arbitrary paths.
  const safePath = screen === "other" ? "/other" :
    ["/event/", "/venue/"].some((prefix) => path.startsWith(prefix))
      ? /^\/(event|venue)\/[0-9a-f-]{36}(?:\/|$)/i.test(path) ? path.split("/").slice(0, 3).join("/") : "/" + screen
      : screen === "guide" ? "/" + path.split("/")[1] : "/" + (screen === "map" ? "" : path.split("/")[1]);
  const location = window.location.origin + safePath;
  if (location === lastPage) return;
  let referrer = previousPage;
  if (!referrer && document.referrer) {
    try {
      const ref = new URL(document.referrer);
      referrer = ref.origin;
    } catch { /* ignore malformed referrers */ }
  }
  lastPage = previousPage = location;
  w.gtag("event", "page_view", { page_location: location, page_referrer: referrer, page_title: screen, origin_screen: screen });
  startAnalyticsSession();
}

/** Browsers that signal "don't share my data" have already answered, so they are never asked. */
export function canAsk() {
  try {
    const signalsNo = (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl;
    // A link that turns counting off is still being handled when the page starts.
    return !signalsNo && !arrivedOn.has("count") && isCounted();
  } catch {
    return false; // Storage is blocked, so an answer couldn't be kept.
  }
}

export function savedChoices(): Choices | null {
  try {
    const saved = JSON.parse(localStorage.getItem(CHOICES_KEY) ?? "null");
    if (!saved) return null;
    const recordings = saved.recordings === true;
    return typeof saved.analytics === "boolean" ? { analytics: saved.analytics, recordings } : { recordings };
  } catch {
    return null;
  }
}

function load(src: string) {
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  document.head.append(script);
}

function startGoogle() {
  if (w.gtag) return;
  w.dataLayer ??= [];
  // Google's script only accepts the arguments object itself, not an array.
  w.gtag = function () {
    // eslint-disable-next-line prefer-rest-params
    w.dataLayer!.push(arguments);
  };
  // The default page location would include arbitrary query parameters; always send safe paths.
  const campaign = savedCampaign();
  w.gtag("js", new Date());
  w.gtag("config", GOOGLE_ID, {
    ...campaign, send_page_view: false, page_location: window.location.origin + "/" + (screenAnalytics().origin_screen ?? "other"),
    page_referrer: "", allow_google_signals: false, allow_ad_personalization_signals: false,
  });
  recordPageView();
  load(`https://www.googletagmanager.com/gtag/js?id=${GOOGLE_ID}`);
}

function startClarity() {
  if (w.clarity) return;
  const clarity: Queue = (...args) => void (clarity.q ??= []).push(args);
  w.clarity = clarity;
  clarity("consentv2", { ad_Storage: "denied", analytics_Storage: "granted" });
  load(`https://www.clarity.ms/tag/${CLARITY_ID}`);
}

/** Loads what this visitor accepted, and Google Analytics where it doesn't need a yes. A no always stands. */
export function startAllowed(rule: AnalyticsRule) {
  if (!canAsk()) return;
  const choices = savedChoices();
  if (choices?.analytics ?? rule !== "opt-in") startGoogle();
  if (choices?.recordings) { startClarity(); startAnalyticsSession(); }
}

export function clearGoogleCookies() {
  const site = window.location.hostname.replace(/^www\./, "");
  for (const name of ["_ga", `_ga_${GOOGLE_ID.slice(2)}`]) {
    for (const domain of ["", `; domain=.${site}`]) document.cookie = `${name}=; max-age=0; path=/${domain}`;
  }
}

export function saveChoices(choices: Choices, rule: AnalyticsRule) {
  localStorage.setItem(CHOICES_KEY, JSON.stringify(choices));
  // Clears Clarity's cookies. It has to come before the page is loaded again.
  if (!choices.recordings) w.clarity?.("consent", false);
  // Also for browsers that got the cookies before this site asked.
  if (choices.analytics === false) {
    clearGoogleCookies();
    sessionStorage.removeItem(CAMPAIGN_KEY);
  }
  if (choices.analytics === false || !choices.recordings) {
    try {
      const windows = JSON.parse(sessionStorage.getItem("backstagemap_activation") ?? "{}");
      if (choices.analytics === false) delete windows.google;
      if (!choices.recordings) delete windows.clarity;
      sessionStorage.setItem("backstagemap_activation", JSON.stringify(windows));
    } catch { /* storage is unavailable */ }
  }
  // Neither script can be unloaded, so turning one off starts the page afresh without it.
  if ((w.gtag && choices.analytics === false) || (w.clarity && !choices.recordings)) window.location.reload();
  else startAllowed(rule);
}
