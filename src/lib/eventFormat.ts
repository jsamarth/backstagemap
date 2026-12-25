import { format } from "date-fns";
import type { EventWithVenue } from "@/types";
import { nycToday, nycTonight, NYC_TZ, type DatePreset } from "@/lib/dates";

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

/** Minutes from the start of a show's date. "19:30" is 1170. */
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const DAY = 24 * 60;

/**
 * True for a show that is most likely over, so "tonight" lists what a visitor can still catch.
 * Without an end time, a show counts as three hours long, or until 4 AM if it starts at 9 PM or later.
 */
export function hasEnded(
  e: Pick<EventWithVenue, "date" | "time_start" | "time_end" | "later_times">,
  now: Date = new Date(),
): boolean {
  const times = startTimes(e).map(minutes);
  if (times.length === 0) return e.date < nycTonight(now);
  // A later set or an end time earlier on the clock than the first set is after midnight.
  const onNight = (m: number) => (m < times[0] ? m + DAY : m);
  const lastStart = onNight(times[times.length - 1]);
  const assumedEnd = lastStart >= 21 * 60 ? DAY + 4 * 60 : lastStart + 3 * 60;
  const end = e.time_end ? onNight(minutes(e.time_end)) : assumedEnd;

  const clock = now.toLocaleTimeString("en-GB", { timeZone: NYC_TZ, hour: "2-digit", minute: "2-digit" });
  const daysSince = Math.round((Date.parse(nycToday(now)) - Date.parse(e.date)) / 86_400_000);
  return daysSince * DAY + minutes(clock) >= end;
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
