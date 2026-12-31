import { inject } from "@vercel/analytics";
import { injectSpeedInsights } from "@vercel/speed-insights";
import { watchForErrors } from "@/lib/browserErrors";
import { countHumanAction, dayAnalytics, startAdVisit, type VisitorAction } from "@/lib/humanVisits";
import { startChoices } from "@/lib/consentPanel";
import { loadSaved } from "@/lib/deviceShows";
import { isFollowed, onFollowsChange, toggleFollow } from "@/lib/follows";
import "@/index.css";

// Topic and venue pages arrive finished from the server. This adds the visit counts, the cookie question and, on
// venue pages, Save, Follow and the map.
watchForErrors();
inject();
injectSpeedInsights();
startChoices(false);
startAdVisit();

document.addEventListener("click", (e) => {
  const link = (e.target as Element).closest?.<HTMLAnchorElement>("a[data-count]");
  const action = link?.dataset.count;
  if (!action || !link) return;
  const id = new URL(link.href).pathname.split("/")[2];
  countHumanAction(action as VisitorAction, {
    event_id: link.dataset.eventId ?? (action === "open_show" ? id : undefined),
    venue_id: link.dataset.venueId ?? (action === "open_venue" ? id : undefined),
    ...dayAnalytics(link.dataset.date ?? ""),
    area: link.dataset.area,
    genre: link.dataset.genre,
    link_kind: link.dataset.linkKind === "venue_site" ? "venue_site" : undefined,
  });
});

// ── Save and Follow ──────────────────────────────────────────────────────────

/** Someone signed in keeps their shows in the account, which takes the database client to read. */
const hasSession = () => {
  try {
    return Object.keys(localStorage).some((key) => /^sb-.+-auth-token$/.test(key));
  } catch {
    return false;
  }
};

function press(button: HTMLElement, on: boolean) {
  button.setAttribute("aria-pressed", String(on));
  const label = button.querySelector<HTMLElement>("[data-label]");
  if (label) label.textContent = (on ? label.dataset.on : label.dataset.off)!;
}

/** A line at the bottom of the screen, for when something didn't work. */
function say(text: string) {
  const line = document.createElement("p");
  line.setAttribute("role", "alert");
  line.className = "fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md bg-foreground px-4 py-3 text-center font-bold text-background";
  line.textContent = text;
  document.body.append(line);
  setTimeout(() => line.remove(), 5000);
}

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const showSaved = (ids: string[]) => all("[data-save]").forEach((b) => press(b, ids.includes(b.dataset.save!)));
const showFollowed = () => all("[data-follow]").forEach((b) => press(b, isFollowed(b.dataset.follow!)));

if (all("[data-save]").length) {
  if (hasSession()) void import("@/lib/plainSave").then(({ savedIds }) => savedIds()).then(showSaved).catch(console.error);
  else {
    const read = () => showSaved(loadSaved().map((e) => e.id));
    read();
    // Back from a show's page the browser can bring this one back as it was.
    window.addEventListener("pageshow", (e) => e.persisted && read());
  }
}
if (all("[data-follow]").length) {
  showFollowed();
  onFollowsChange(showFollowed);
  window.addEventListener("pageshow", (e) => e.persisted && showFollowed());
}

// One at a time, so saving and quickly unsaving a show happen in that order.
let lastSave = Promise.resolve();
document.addEventListener("click", (e) => {
  const button = (e.target as Element).closest?.<HTMLElement>("[data-save], [data-follow]");
  if (!button) return;
  const on = button.getAttribute("aria-pressed") !== "true";
  const { save: id, follow, name = "", area } = button.dataset;
  if (id) {
    if (button.getAttribute("aria-busy") === "true") return;
    const same = all("[data-save]").filter((b) => b.dataset.save === id);
    // "Saved" shows only once it is: someone who leaves at once would otherwise lose the show without knowing.
    same.forEach((b) => {
      b.setAttribute("aria-busy", "true");
      const label = b.querySelector("[data-label]");
      if (label && on) label.textContent = "Saving…";
    });
    const settle = (saved: boolean) =>
      same.forEach((b) => {
        b.removeAttribute("aria-busy");
        press(b, saved);
      });
    lastSave = lastSave
      .then(() => import("@/lib/plainSave"))
      .then(({ setSaved }) => setSaved(id, on))
      .then(() => settle(on))
      .catch((err) => {
        console.error(err);
        settle(!on);
        say(on ? "The show wasn't saved. Please try again." : "The show is still saved. Please try again.");
      });
  } else if (follow) {
    try {
      const now = toggleFollow({ id: follow, name });
      showFollowed();
      countHumanAction(now ? "follow_venue" : "unfollow_venue", { venue_id: follow, area });
    } catch {
      say("This browser doesn't let us remember venues.");
    }
  }
});

// ── Map ──────────────────────────────────────────────────────────────────────

const mapAt = document.querySelector<HTMLElement>("[data-venue-map]");
if (mapAt) {
  // The page is complete without it, so it waits until the rest has loaded and the map is near the screen.
  const near = new IntersectionObserver(
    (seen) => {
      if (!seen.some((s) => s.isIntersecting)) return;
      near.disconnect();
      import("@/lib/plainMap").then(({ drawVenueMap }) => drawVenueMap(mapAt)).catch(console.error);
    },
    { rootMargin: "300px" },
  );
  if (document.readyState === "complete") near.observe(mapAt);
  else window.addEventListener("load", () => near.observe(mapAt), { once: true });
}
