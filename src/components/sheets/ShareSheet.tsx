import { useState } from "react";
import { Sheet, SheetButtons } from "@/components/sheets/Sheet";
import { useSite } from "@/hooks/useSite";
import { dayLabel, formatTime, knownPrice } from "@/lib/eventFormat";
import { shareOrCopy, shareUrl, type ShareResult } from "@/lib/share";
import { countHumanAction, screenAnalytics, showAnalytics } from "@/lib/humanVisits";
import { button } from "@/lib/ui";
import type { EventWithVenue } from "@/types";

export function ShareSheet({ show }: { show: EventWithVenue }) {
  const { closeSheet } = useSite();
  const [result, setResult] = useState<ShareResult | null>(null);
  const canShare = typeof navigator.share === "function";

  const share = async () => {
    const analytics = { ...screenAnalytics(), ...showAnalytics(show) };
    const outcome = await shareOrCopy(shareUrl(show));
    if (outcome === "shared" || outcome === "copied") countHumanAction("share_show", analytics);
    setResult(outcome);
  };

  return (
    <Sheet title="Share this show" onClose={closeSheet}>
      <div className="mx-auto flex aspect-square max-w-[300px] flex-col bg-accent p-5 text-accent-foreground md:max-w-[380px] md:p-[26px]">
        <p className="text-[84px] font-extrabold leading-[.8] stretch-narrow md:text-[112px]">
          {show.time_start ? formatTime(show.time_start) : dayLabel(show.date).slice(0, 3)}
        </p>
        <p className="mt-auto line-clamp-3 text-[27px] font-extrabold leading-none stretch-tight md:text-[34px]">{show.event_name}</p>
        <p className="mt-3.5 flex justify-between gap-2.5 border-t-2 border-accent-foreground pt-2.5 text-[15px] font-bold">
          <span>
            {show.venues.name}, {dayLabel(show.date)}
          </span>
          <span className="flex-none">{knownPrice(show)}</span>
        </p>
      </div>
      <SheetButtons>
        <button type="button" onClick={share} className={button("solid")}>
          {result === "copied" ? "Copied" : result === "failed" ? "Couldn't copy the link" : canShare ? "Share" : "Copy link"}
        </button>
        <button type="button" onClick={closeSheet} className={button()}>
          Close
        </button>
      </SheetButtons>
    </Sheet>
  );
}
