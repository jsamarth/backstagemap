import { knownPrice, priceConfidence, priceLabel, type Confidence } from "@/lib/eventFormat";
import { cn } from "@/lib/utils";
import type { EventWithVenue } from "@/types";

const BARS: Record<Confidence, number> = { low: 1, medium: 2, high: 3 };

/** Three rising bars, filled to show how sure a price is. */
export function ConfidenceBars({ level }: { level: Confidence }) {
  return (
    <span role="img" aria-label={`${level} price confidence`} title={`Price confidence: ${level}`} className="inline-flex items-end gap-[2px]">
      {["h-[5px]", "h-[9px]", "h-[13px]"].map((height, i) => (
        <span key={height} className={cn("w-[4px] border border-foreground", height, i < BARS[level] && "bg-foreground")} />
      ))}
    </span>
  );
}

/** Says what the bars rate, under the title of pages that list shows. */
export const BARS_KEY = "Bars show how sure we are of a price.";

/** A show's price with its confidence, for lists. With no price there is nothing to rate, so no bars. */
export function Price({ show, className }: { show: EventWithVenue; className?: string }) {
  if (!knownPrice(show)) return <span className={className}>{priceLabel(show)}</span>;
  return (
    <span className={cn("inline-flex items-baseline gap-2 whitespace-nowrap", className)}>
      {priceLabel(show)}
      <ConfidenceBars level={priceConfidence(show)} />
    </span>
  );
}
