import { useEffect, useState } from "react";
import { Highlight } from "@/components/Highlight";
import { RecordingAsk } from "@/components/RecordingAsk";
import { Sheet, SheetButtons } from "@/components/sheets/Sheet";
import { countHumanAction, countSight } from "@/lib/humanVisits";
import { button } from "@/lib/ui";

const STORAGE_KEY = "backstagemap_welcomed";

function isFirstVisit() {
  try {
    return !localStorage.getItem(STORAGE_KEY);
  } catch {
    return false;
  }
}

export function WelcomeSheet() {
  const [open, setOpen] = useState(isFirstVisit);
  useEffect(() => {
    if (open) countSight("see_welcome");
  }, [open]);
  if (!open) return <RecordingAsk />;

  const close = () => {
    countHumanAction("close_welcome");
    localStorage.setItem(STORAGE_KEY, "1");
    setOpen(false);
  };
  return (
    <Sheet
      image="/logo-no-bg.png"
      title="Live music in New York, by the hour"
      lead={
        <>
          Bands, DJs, open mics and jams, pulled from venue calendars into one map. Tap a neighborhood to see its venues,
          or open the list to see what starts when. <Highlight>Highlighted</Highlight> shows are free.
        </>
      }
      onClose={close}
    >
      <p className="text-muted-foreground">Listings aren't always right, so check with the venue before you head out.</p>
      <SheetButtons>
        <button type="button" onClick={close} className={button("solid")}>
          Show me tonight
        </button>
      </SheetButtons>
    </Sheet>
  );
}
