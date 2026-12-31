import { AudioLines, Disc3, MicVocal, Music2, UsersRound } from "lucide-react";
import { genreLabel, typeLabel } from "@/lib/shows";
import type { EventWithVenue } from "@/types";

/** A readable, monochrome distinction between a show's format and musical genre. */
export function ShowKind({ show }: { show: EventWithVenue }) {
  const kind = typeLabel(show) ?? (show.event_type === "live_band" ? "Live music" : null);
  const genre = genreLabel(show);
  const Icon = show.event_type === "dj" ? Disc3 : show.event_type === "jam_session" ? UsersRound :
    show.event_type === "open_mic" ? MicVocal : show.event_type === "live_band" ? Music2 : AudioLines;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 text-[13px] font-medium leading-snug text-muted-foreground">
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {[kind, genre].filter(Boolean).join(" · ") || "Music"}
    </span>
  );
}
