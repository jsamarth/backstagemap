import { inject } from "@vercel/analytics";
import { injectSpeedInsights } from "@vercel/speed-insights";
import { watchForErrors } from "@/lib/browserErrors";
import { countHumanAction, dayAnalytics, startAdVisit, type VisitorAction } from "@/lib/humanVisits";
import { startChoices } from "@/lib/consentPanel";
import "@/index.css";

// Topic and venue pages arrive finished from the server. This only adds the visit counts and the cookie question.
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
