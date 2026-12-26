import { format } from "date-fns";
import type { EventWithVenue } from "@/types";
import { nightOrder, startTimes } from "@api/_lib/nights";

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
  return e.price_type === "ticketed" ? "Ticketed" : "Price not listed";
}

/** "7 PM", or "7 PM & 9:30 PM" when a show has several sets. */
export function timesLabel(e: Pick<EventWithVenue, "time_start" | "later_times">): string | null {
  return startTimes(e).map(formatTime).filter(Boolean).join(" & ") || null;
}

const asDate = (date: string) => new Date(date + "T12:00:00");

/** "Sat, Dec 26" */
export const dayLabel = (date: string) => format(asDate(date), "EEE, MMM d");
/** "Saturday, December 26" */
export const longDay = (date: string) => format(asDate(date), "EEEE, MMMM d");
/** "December 26" */
export const monthDay = (date: string) => format(asDate(date), "MMMM d");
/** "Sat 26" */
export const shortDay = (date: string) => format(asDate(date), "EEE d");

/** "Tonight", "Tomorrow", or the day's name within a week, then its date. */
export function nightName(date: string, tonight: string): string {
  const days = Math.round((asDate(date).getTime() - asDate(tonight).getTime()) / 86_400_000);
  if (days === 0) return "Tonight";
  if (days === 1) return "Tomorrow";
  return format(asDate(date), days > 1 && days < 7 ? "EEEE" : "EEEE, MMM d");
}

export const countShows = (n: number) => `${n} ${n === 1 ? "show" : "shows"}`;

/** Sorted by date, then start time, with unknown start times last. */
export function sortEvents<T extends Pick<EventWithVenue, "date" | "time_start">>(events: T[]): T[] {
  return [...events].sort((a, b) => {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    if (!a.time_start) return b.time_start ? 1 : 0;
    if (!b.time_start) return -1;
    return nightOrder(a.time_start).localeCompare(nightOrder(b.time_start));
  });
}
