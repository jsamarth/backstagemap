import { genreLook } from "@/lib/genreLook";
import { cn } from "@/lib/utils";
import type { EventWithVenue } from "@/types";

/** A small square in the genre's color. Always beside the genre's name, never instead of it. */
export function GenreSwatch({ show, className }: { show: EventWithVenue; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-3.5 align-[-1px] ring-1 ring-white/35", className)} style={{ background: genreLook(show).color }} />;
}
