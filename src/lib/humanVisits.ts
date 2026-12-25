import { nycToday } from "@/lib/dates";

/** What counts as a real person using the site. Loading a page does not. */
export type HumanAction = "map" | "filter" | "show" | "ticket";

// Which actions this browser has already counted today. Never sent anywhere.
const VISIT_KEY = "backstagemap_visit";
// Set by opening the site with ?count=off, so the owner's own devices aren't counted.
const OPT_OUT_KEY = "backstagemap_dont_count";

// Previews and local copies can share the live database, so only the real site counts.
const COUNTED_HOSTS = (import.meta.env.VITE_COUNTED_HOSTS ?? "www.backstagemap.com,backstagemap.com").split(",");

export function setCounted(counted: boolean) {
  if (counted) localStorage.removeItem(OPT_OUT_KEY);
  else localStorage.setItem(OPT_OUT_KEY, "1");
}

function countedToday(today: string): HumanAction[] {
  try {
    const visit = JSON.parse(localStorage.getItem(VISIT_KEY) ?? "null");
    return visit?.day === today && Array.isArray(visit.actions) ? visit.actions : [];
  } catch {
    return [];
  }
}

/**
 * Adds this visit to today's anonymous totals, at most once per action per day.
 * Call it only from something the visitor did, never from an effect or a timer.
 */
export function countHumanAction(action: HumanAction) {
  if (!COUNTED_HOSTS.includes(window.location.hostname)) return;
  // Automated browsers say so here, and clicks made by a script don't activate the page.
  // A wheel zoom doesn't either, so the map checks its own events instead.
  if (navigator.webdriver) return;
  if (action !== "map" && navigator.userActivation?.hasBeenActive === false) return;

  try {
    if (localStorage.getItem(OPT_OUT_KEY)) return;
    const today = nycToday();
    const actions = countedToday(today);
    if (actions.includes(action)) return;
    localStorage.setItem(VISIT_KEY, JSON.stringify({ day: today, actions: [...actions, action] }));
    const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
    fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/rpc/record_human_action`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_action: action, p_new_visit: actions.length === 0 }),
      // Plain pages open shows with an ordinary link, which would cancel the request otherwise.
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Storage is blocked: better to miss a visit than to count it on every action.
  }
}
