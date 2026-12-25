import { format } from "date-fns";
import type { EventWithVenue } from "@/types";
import { nycToday, NYC_TZ, type DatePreset } from "@/lib/dates";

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
  if (e.price_type === "cover") return "Cover";
  return e.price_type === "ticketed" ? "Tickets" : "Price not listed";
}

/** Every start time of a show, as HH:MM. */
export function startTimes(e: Pick<EventWithVenue, "time_start" | "later_times">): string[] {
  return [e.time_start, ...(e.later_times ?? [])].filter((t): t is string => !!t).map((t) => t.slice(0, 5));
}

/** "7 PM", or "7 PM & 9:30 PM" when a show has several sets. */
export function timesLabel(e: Pick<EventWithVenue, "time_start" | "later_times">): string | null {
  return startTimes(e).map(formatTime).filter(Boolean).join(" & ") || null;
}

/**
 * After midnight, last night's list still counts as tonight. This is true for the shows on it that
 * have most likely ended: past their end time, or with no end time and a last set before 9 PM.
 */
export function endedLastNight(
  e: Pick<EventWithVenue, "date" | "time_start" | "time_end" | "later_times">,
  now: Date = new Date(),
): boolean {
  if (e.date >= nycToday(now)) return false;
  const lastStart = startTimes(e).at(-1);
  if (!lastStart) return false;
  const afterMidnight = (t: string) => t < "05:00";
  if (e.time_end) {
    const end = e.time_end.slice(0, 5);
    const clock = now.toLocaleTimeString("en-GB", { timeZone: NYC_TZ, hour: "2-digit", minute: "2-digit" });
    return !afterMidnight(end) || end <= clock;
  }
  return !afterMidnight(lastStart) && lastStart < "21:00";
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
