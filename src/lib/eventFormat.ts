import { format } from "date-fns";
import type { EventWithVenue } from "@/types";
import type { DatePreset } from "@/lib/dates";

export function formatTime(t: string | null): string | null {
  if (!t) return null;
  const [h, m] = t.split(":");
  const hour = parseInt(h, 10);
  if (Number.isNaN(hour)) return null;
  const suffix = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return m && m !== "00" ? `${h12}:${m} ${suffix}` : `${h12} ${suffix}`;
}

export function priceLabel(e: Pick<EventWithVenue, "price_type" | "price_amount">): string {
  if (e.price_type === "free") return "Free";
  if (e.price_amount != null) return `$${e.price_amount}`;
  return e.price_type === "cover" ? "Cover" : "Tickets";
}

export function dayLabel(date: string): string {
  return format(new Date(date + "T12:00:00"), "EEE, MMM d");
}

/** Sorted by date, then start time, with unknown start times last. */
export function sortEvents(events: EventWithVenue[]): EventWithVenue[] {
  return [...events].sort((a, b) => {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    if (!a.time_start) return b.time_start ? 1 : 0;
    if (!b.time_start) return -1;
    return a.time_start.localeCompare(b.time_start);
  });
}

export function headline(
  count: number,
  preset: DatePreset | null,
  date: string | null,
  weekendName = "This weekend",
): string {
  const shows = `${count} show${count === 1 ? "" : "s"}`;
  switch (preset) {
    case "tonight":
      return `${shows} tonight`;
    case "tomorrow":
      return `${shows} tomorrow`;
    case "weekend":
      return `${shows} ${weekendName.toLowerCase()}`;
    case "any":
      return `${count} upcoming show${count === 1 ? "" : "s"}`;
    default:
      return date ? `${shows} on ${dayLabel(date)}` : shows;
  }
}
