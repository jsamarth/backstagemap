import { analyticsRule, canAsk, saveChoices, savedChoices, startAllowed, type AnalyticsRule } from "@/lib/consent";
import { button, LINK } from "@/lib/ui";

const PANEL_ID = "choices";
const BUTTON = button("outline", "min-h-11 flex-1 px-2");

// Each has to stay true for the visitors who see it: in the US nothing here turns Google Analytics off.
const QUESTION: Record<AnalyticsRule, string> = {
  always:
    "We use Google Analytics cookies on all visits from the US. OK to also record your visit with Microsoft Clarity? Typing is hidden. Both show us what to fix.",
  "opt-out":
    "Google Analytics cookies are on unless you turn them off. OK to also record your visit with Microsoft Clarity? Both show us what to fix.",
  "opt-in":
    "OK to use Google Analytics cookies and record visits with Microsoft Clarity? They show us what to fix.",
};

/**
 * The cookie and recording question. It sits over the bottom of the page without blocking the rest,
 * and leaving it unanswered never starts a recording. Plain DOM, because the pages without React ask it too.
 */
export async function openChoices(aboveTabs: boolean) {
  const rule = await analyticsRule();
  if (!canAsk() || document.getElementById(PANEL_ID)) return;
  const now = savedChoices();
  const panel = document.createElement("section");
  panel.id = PANEL_ID;
  panel.setAttribute("aria-label", "Cookies and recordings");
  panel.className = `fixed inset-x-0 ${aboveTabs ? "bottom-[calc(58px+env(safe-area-inset-bottom,0px))]" : "bottom-0"} z-40 border-t-4 border-foreground bg-background px-4 py-3 text-foreground md:inset-x-auto md:bottom-5 md:right-5 md:w-[420px] md:border-2 md:p-5`;
  panel.innerHTML = `
    <h2 class="text-xl font-extrabold leading-tight stretch-tight">Cookies and recordings</h2>
    <p class="pb-3 pt-1 text-[15px] leading-snug">${QUESTION[rule]} <a href="/privacy" class="${LINK}">Privacy</a></p>
    <form hidden class="pb-3">
      <label class="flex min-h-11 items-center gap-3"><input type="checkbox" name="analytics" class="size-5 flex-none accent-foreground" /><span><b>Analytics cookies.</b> Pages, clicks and time spent.</span></label>
      <label class="flex min-h-11 items-center gap-3"><input type="checkbox" name="recordings" class="size-5 flex-none accent-foreground" /><span><b>Recordings.</b> Taps and scrolling. Typing is hidden.</span></label>
    </form>
    <div class="flex gap-2">
      <button type="button" data-do="accept" class="${BUTTON}">${rule === "always" ? "Allow recording" : "Accept all"}</button>
      <button type="button" data-do="reject" class="${BUTTON}">${rule === "always" ? "Don't record" : "Reject all"}</button>
      ${rule === "always" ? "" : `<button type="button" data-do="choose" class="${BUTTON}">Choose</button>`}
    </div>`;

  const form = panel.querySelector("form")!;
  const box = (name: string) => form.querySelector<HTMLInputElement>(`[name=${name}]`)!;
  const choose = panel.querySelector<HTMLButtonElement>("[data-do=choose]");
  const showOptions = () => {
    if (!choose) return;
    form.hidden = false;
    choose.textContent = "Save";
  };
  box("analytics").checked = now?.analytics ?? rule === "opt-out";
  box("recordings").checked = !!now?.recordings;
  if (now) showOptions();

  panel.addEventListener("click", (e) => {
    const what = (e.target as Element).closest<HTMLElement>("[data-do]")?.dataset.do;
    if (!what) return;
    if (what === "choose" && form.hidden) {
      showOptions();
      box("analytics").focus();
      return;
    }
    panel.remove();
    const recordings = what === "choose" ? box("recordings").checked : what === "accept";
    const analytics = what === "choose" ? box("analytics").checked : what === "accept";
    saveChoices(rule === "always" ? { recordings } : { analytics, recordings }, rule);
  });
  document.body.append(panel);
}

/** On arrival: starts what is allowed, and asks what this visitor hasn't answered yet. */
export async function startChoices(aboveTabs: boolean) {
  if (!canAsk()) return;
  const rule = await analyticsRule();
  startAllowed(rule);
  const saved = savedChoices();
  // Someone who answered in the US wasn't asked about analytics, so elsewhere they still are.
  if (!saved || (rule !== "always" && saved.analytics === undefined)) await openChoices(aboveTabs);
}
