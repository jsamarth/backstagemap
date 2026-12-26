import { isCounted } from "@/lib/humanVisits";

/** What a visitor allowed. Both stay off until they answer. */
export interface Choices {
  analytics: boolean;
  recordings: boolean;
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
    return saved ? { analytics: saved.analytics === true, recordings: saved.recordings === true } : null;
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

/** Loads only what this visitor accepted. Until then Google Analytics and Clarity get nothing. */
export function startAccepted() {
  const choices = savedChoices();
  if (!choices || !canAsk()) return;
  if (choices.analytics) startGoogle();
  if (choices.recordings) startClarity();
}

function clearGoogleCookies() {
  const site = window.location.hostname.replace(/^www\./, "");
  for (const name of ["_ga", `_ga_${GOOGLE_ID.slice(2)}`]) {
    for (const domain of ["", `; domain=.${site}`]) document.cookie = `${name}=; max-age=0; path=/${domain}`;
  }
}

export function saveChoices(choices: Choices) {
  localStorage.setItem(CHOICES_KEY, JSON.stringify(choices));
  // Clears Clarity's cookies. It has to come before the page is loaded again.
  if (!choices.recordings) w.clarity?.("consent", false);
  // Also for browsers that got the cookies before this site asked.
  if (!choices.analytics) clearGoogleCookies();
  // Neither script can be unloaded, so turning one off starts the page afresh without it.
  if ((w.gtag && !choices.analytics) || (w.clarity && !choices.recordings)) window.location.reload();
  else startAccepted();
}
