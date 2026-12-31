import { addToTotals, isCounted } from "@/lib/humanVisits";

// Tells us when the site breaks in a visitor's browser. The daily health check emails when there were any
// (.github/workflows/health-check.yml). Nothing about who the visitor is goes with it.

/** One broken thing often fails over and over, so a page load reports at most this many different errors. */
const MAX_REPORTS = 3;
const reported = new Set<string>();

// Browsers raise these on pages that work, and a dropped connection isn't ours to fix. A list that
// doesn't load is reported by LoadError instead.
const HARMLESS = /^(ResizeObserver loop|Script error|(Failed to fetch|Load failed|NetworkError when attempting to fetch resource|The network connection was lost)\.?$)/;

/** An error message can quote an address or something typed, so those parts stay in the browser. */
const withoutPersonal = (text: string) =>
  text
    .replace(/[^\s"'<>]+@[^\s"'<>]+/g, "[email]")
    .replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/g, "$1")
    .slice(0, 200);

/** Where in our own code it happened, as "app-abc123.js:1:234", or null when an extension or another site's script broke. */
function placeOf(stack: string, message: string): string | null {
  const address = /[\w-]+:\/\/[^\s)]+/;
  // The top line is where it broke. The rest is only what led there. Some browsers put the message first,
  // which can quote an address of its own: the only one there is when a part of the site didn't arrive.
  const top = (stack.replace(message, "").match(address) ?? message.match(address))?.[0];
  // Some apps' built-in browsers run scripts of their own in the page. Ours are all under /assets/.
  return top?.startsWith(`${window.location.origin}/assets/`) ? top.split("/").at(-1)!.replace(/\?[^:]*/, "").slice(0, 100) : null;
}

export function reportError(message: string, place = "") {
  try {
    if (!isCounted() || reported.size >= MAX_REPORTS) return;
    const text = withoutPersonal(message);
    if (reported.has(text)) return;
    reported.add(text);
    // Only the kind of page, such as "/event".
    addToTotals("record_browser_error", { p_message: text, p_place: place, p_page: `/${window.location.pathname.split("/")[1]}`.slice(0, 50) });
  } catch {
    // Storage is blocked, so we can't tell whether this browser opted out.
  }
}

function reportThrown(thrown: unknown, file?: string) {
  if (!(thrown instanceof Error) || thrown.name === "AbortError" || HARMLESS.test(thrown.message)) return;
  const place = placeOf(thrown.stack || file || "", thrown.message);
  if (place) reportError(`${thrown.name}: ${thrown.message}`, place);
}

/** Call once, before anything else on the page can break. */
export function watchForErrors() {
  window.addEventListener("error", (e) => reportThrown(e.error, `${e.filename}:${e.lineno}:${e.colno}`));
  window.addEventListener("unhandledrejection", (e) => reportThrown(e.reason));
}
