import { inject } from "@vercel/analytics";
import { injectSpeedInsights } from "@vercel/speed-insights";
import { watchForErrors } from "@/lib/browserErrors";
import { countHumanAction, startAdVisit, type VisitorAction } from "@/lib/humanVisits";
import { startChoices } from "@/lib/consentPanel";
import "@/index.css";

// Topic and venue pages arrive finished from the server. This only adds the visit counts and the cookie question.
watchForErrors();
inject();
injectSpeedInsights();
startChoices(false);
startAdVisit();

document.addEventListener("click", (e) => {
  const action = (e.target as Element).closest?.<HTMLElement>("a[data-count]")?.dataset.count;
  if (action) countHumanAction(action as VisitorAction);
});
