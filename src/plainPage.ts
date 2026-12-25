import { inject } from "@vercel/analytics";
import { injectSpeedInsights } from "@vercel/speed-insights";
import { countHumanAction } from "@/lib/humanVisits";
import "@/index.css";

// Topic and venue pages arrive finished from the server. This only adds the visit counts.
inject();
injectSpeedInsights();

document.addEventListener("click", (e) => {
  if ((e.target as Element).closest?.('a[data-count="show"]')) countHumanAction("show");
});
