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

type Priced = Pick<EventWithVenue, "price_type" | "price_amount" | "price_confidence" | "minimum_spend_required" | "minimum_spend_amount">;
type Admission = Omit<Priced, "price_confidence">;

/** "Free" or an amount, or null when the venue's site states neither. */
export function knownPrice(e: Admission): string | null {
  if (e.minimum_spend_required || e.minimum_spend_amount) {
    const min = e.minimum_spend_amount == null ? "Purchase minimum" : `$${e.minimum_spend_amount} minimum`;
    return e.price_amount ? `$${e.price_amount} + ${min}` : e.price_type === "free" ? `Free entry · ${min}` : min;
  }
  if (e.price_type === "free") return "Free";
  if (e.price_amount == null) return null;
  return `$${Number.isInteger(e.price_amount) ? e.price_amount : e.price_amount.toFixed(2)}`;
}

export const priceLabel = (e: Admission) => knownPrice(e) ?? "Check venue for price";

export type Confidence = "low" | "medium" | "high";

/** How sure the site is of the price it shows. Low covers no price, and old ones nobody has confirmed. */
export function priceConfidence(e: Priced): Confidence {
  return knownPrice(e) && (e.price_confidence === "high" || e.price_confidence === "medium") ? e.price_confidence : "low";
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

type Starting = Pick<EventWithVenue, "date" | "time_start">;

/** By date, then start time, with unknown start times last. */
export function byStart(a: Starting, b: Starting): number {
  const d = a.date.localeCompare(b.date);
  if (d !== 0) return d;
  if (!a.time_start) return b.time_start ? 1 : 0;
  if (!b.time_start) return -1;
  return nightOrder(a.time_start).localeCompare(nightOrder(b.time_start));
}

export const sortEvents = <T extends Starting>(events: T[]): T[] => [...events].sort(byStart);
