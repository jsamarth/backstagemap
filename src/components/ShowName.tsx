import { isActuallyFree } from "@api/_lib/listingFacts";
import type { EventWithVenue } from "@/types";
import { cn } from "@/lib/utils";

/** A show's name, highlighted when it is free. */
export function ShowName({ show, className }: { show: EventWithVenue; className?: string }) {
  return (
    <b
      className={cn(
        "box-decoration-clone font-[750] stretch-snug group-hover:underline",
        isActuallyFree(show) && "-ml-1 bg-accent px-1 py-px text-accent-foreground",
        className,
        // Last, because a font size resets it.
        "leading-[1.22]",
      )}
    >
      {show.event_name}
    </b>
  );
}
