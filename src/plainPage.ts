import { inject } from "@vercel/analytics";
import { injectSpeedInsights } from "@vercel/speed-insights";
import { countHumanAction, type VisitorAction } from "@/lib/humanVisits";
import { startRecording } from "@/lib/recording";
import "@/index.css";

// Topic and venue pages arrive finished from the server. This only adds the visit counts.
inject();
injectSpeedInsights();
// Only for someone who already said yes in the app.
startRecording();

document.addEventListener("click", (e) => {
  const action = (e.target as Element).closest?.<HTMLElement>("a[data-count]")?.dataset.count;
  if (action) countHumanAction(action as VisitorAction);
});
