import { canAsk, saveChoices, savedChoices, startAccepted } from "@/lib/consent";
import { button, LINK } from "@/lib/ui";

const PANEL_ID = "choices";
const BUTTON = button("outline", "min-h-11 flex-1 px-2");

/**
 * The cookie and recording question. It sits over the bottom of the page without blocking the rest,
 * and leaving it unanswered counts as no. Plain DOM, because the pages without React ask it too.
 */
export function openChoices(aboveTabs: boolean) {
  if (!canAsk() || document.getElementById(PANEL_ID)) return;
  const now = savedChoices();
  const panel = document.createElement("section");
  panel.id = PANEL_ID;
  panel.setAttribute("aria-label", "Cookies and recordings");
  panel.className = `fixed inset-x-0 ${aboveTabs ? "bottom-[calc(58px+env(safe-area-inset-bottom,0px))]" : "bottom-0"} z-40 border-t-4 border-foreground bg-background px-4 py-3 text-foreground md:inset-x-auto md:bottom-5 md:right-5 md:w-[420px] md:border-2 md:p-5`;
  panel.innerHTML = `
    <h2 class="text-xl font-extrabold leading-tight stretch-tight">Cookies and recordings</h2>
    <p class="pb-3 pt-1 text-[15px] leading-snug">OK to use Google Analytics cookies and record visits with Microsoft Clarity? They show us what to fix. <a href="/privacy" class="${LINK}">Privacy</a></p>
    <form hidden class="pb-3">
      <label class="flex min-h-11 items-center gap-3"><input type="checkbox" name="analytics" class="size-5 flex-none accent-foreground" /><span><b>Analytics cookies.</b> Pages, clicks and time spent.</span></label>
      <label class="flex min-h-11 items-center gap-3"><input type="checkbox" name="recordings" class="size-5 flex-none accent-foreground" /><span><b>Recordings.</b> Taps and scrolling. Typing is hidden.</span></label>
    </form>
    <div class="flex gap-2">
      <button type="button" data-do="accept" class="${BUTTON}">Accept all</button>
      <button type="button" data-do="reject" class="${BUTTON}">Reject all</button>
      <button type="button" data-do="choose" class="${BUTTON}">Choose</button>
    </div>`;

  const form = panel.querySelector("form")!;
  const box = (name: string) => form.querySelector<HTMLInputElement>(`[name=${name}]`)!;
  const choose = panel.querySelector<HTMLButtonElement>("[data-do=choose]")!;
  const showOptions = () => {
    form.hidden = false;
    choose.textContent = "Save";
  };
  box("analytics").checked = !!now?.analytics;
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
    saveChoices(
      what === "choose"
        ? { analytics: box("analytics").checked, recordings: box("recordings").checked }
        : { analytics: what === "accept", recordings: what === "accept" },
    );
  });
  document.body.append(panel);
}

/** On arrival: starts what was accepted before, or asks. */
export function startChoices(aboveTabs: boolean) {
  if (savedChoices()) startAccepted();
  else openChoices(aboveTabs);
}
