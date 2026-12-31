import { useEffect, useId, useRef, useState } from "react";
import { useSite } from "@/hooks/useSite";
import { useToast } from "@/hooks/use-toast";
import { countHumanAction } from "@/lib/humanVisits";
import { findPosition, locationProblem } from "@/lib/location";
import type { SortKey } from "@/lib/sorting";
import { cn } from "@/lib/utils";

const LABELS: Record<SortKey, string> = {
  time: "Time",
  distance: "Distance",
  price: "Price, lowest first",
  name: "Name, A to Z",
};

interface SortMenuProps {
  /** What the page's own order is called. It stands in for "Time" where the page is in order of time anyway. */
  usual?: string;
  /** Whether the page's own order isn't by time, so that "Time" is a choice of its own. */
  offerTime?: boolean;
  className?: string;
}

/** Puts a list in another order. Asks for the visitor's location only when they pick "Distance". */
export function SortMenu({ usual = LABELS.time, offerTime = false, className }: SortMenuProps) {
  const { sort, setSort, setPosition } = useSite();
  const { toast } = useToast();
  const id = useId();
  const [isLocating, setIsLocating] = useState(false);
  // Only the last choice counts, and none after leaving the page.
  const choice = useRef(0);
  useEffect(() => () => void choice.current++, []);

  const pick = async (next: SortKey | null) => {
    const mine = ++choice.current;
    setIsLocating(next === "distance");
    if (next === "distance") {
      try {
        const position = await findPosition();
        if (mine !== choice.current) return;
        setPosition(position);
      } catch (error) {
        if (mine === choice.current) toast(locationProblem(error));
        return;
      } finally {
        if (mine === choice.current) setIsLocating(false);
      }
    }
    countHumanAction("change_sort", { sort_by: next ?? "time" });
    setSort(next);
  };

  const current = isLocating ? "distance" : sort === "time" && !offerTime ? null : sort;
  const note = isLocating
    ? "Finding where you are."
    : current === "distance"
      ? "In a straight line from you."
      : current === "price"
        ? "Shows with no listed price come last."
        : null;
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", className)}>
      <label htmlFor={id} className="text-sm font-semibold">
        Sort by
      </label>
      <select
        id={id}
        value={current ?? ""}
        onChange={(e) => void pick((e.target.value || null) as SortKey | null)}
        className="min-h-11 cursor-pointer rounded-none border border-foreground bg-background px-2.5 text-base font-bold text-foreground"
      >
        <option value="">{usual}</option>
        {offerTime && <option value="time">{LABELS.time}</option>}
        {navigator.geolocation && <option value="distance">{LABELS.distance}</option>}
        <option value="price">{LABELS.price}</option>
        <option value="name">{LABELS.name}</option>
      </select>
      <span role="status" className="text-sm text-muted-foreground">{note}</span>
    </div>
  );
}
