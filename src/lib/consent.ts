import { isCounted } from "@/lib/humanVisits";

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
const GOOGLE_ID = "G-V19YG451YT";
// The Microsoft Clarity project that keeps the recordings. The tests use a made-up one.
const CLARITY_ID = import.meta.env.VITE_CLARITY_PROJECT ?? "zz9mr80oak";

type Queue = ((...args: unknown[]) => void) & { q?: unknown[][] };
type TagWindow = Window & { gtag?: Queue; dataLayer?: unknown[]; clarity?: Queue };
const w = window as TagWindow;

// An ad's tags sit in the address the visitor arrived on, and are gone once they move to another page.
const arrivedOn = new URLSearchParams(window.location.search);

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
  const campaign = Object.fromEntries(
    [
      ["campaign_source", "utm_source"],
      ["campaign_medium", "utm_medium"],
      ["campaign_name", "utm_campaign"],
      ["campaign_term", "utm_term"],
    ].flatMap(([field, tag]) => (arrivedOn.has(tag) ? [[field, arrivedOn.get(tag)]] : [])),
  );
  w.gtag("js", new Date());
  w.gtag("config", GOOGLE_ID, campaign);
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
  if (choices?.recordings) startClarity();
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
  if (choices.analytics === false) clearGoogleCookies();
  // Neither script can be unloaded, so turning one off starts the page afresh without it.
  if ((w.gtag && choices.analytics === false) || (w.clarity && !choices.recordings)) window.location.reload();
  else startAllowed(rule);
}
