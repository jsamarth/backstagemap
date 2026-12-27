// When a night starts, ends and what is still on. Shared by the app and the pages in api/,
// so both list the same shows for "tonight".

import { nycToday } from "./scrapeRules.js";

/**
 * A night out runs past midnight, so "tonight" lasts until this hour in New York. It is also midnight
 * in California, when a Product Hunt day starts, so its first visitors see the coming night.
 */
export const NIGHT_ENDS_HOUR = 3;

/** The date "tonight" means in New York: it runs until 3 AM. */
export function tonightNyc(now: Date = new Date()): string {
  return nycToday(new Date(now.getTime() - NIGHT_ENDS_HOUR * 3_600_000));
}

export interface ShowTimes {
  date: string;
  time_start: string | null;
  time_end: string | null;
  later_times?: string[] | null;
}

/** Every start time of a show, as HH:MM. */
export function startTimes(e: Pick<ShowTimes, "time_start" | "later_times">): string[] {
  return [e.time_start, ...(e.later_times ?? [])].filter((t): t is string => !!t).map((t) => t.slice(0, 5));
}

/** Sorts a night's times: 00:30 comes after 23:00. */
export const nightOrder = (t: string) => (t < "05:00" ? `1${t}` : `0${t}`);

/** Minutes from the start of a show's date. "19:30" is 1170. */
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const DAY = 24 * 60;

/**
 * True for a show that is most likely over, so "tonight" lists what a visitor can still catch.
 * Without an end time, a show counts as three hours long, or until the night ends if it starts at 9 PM or later.
 */
export function hasEnded(e: ShowTimes, now: Date = new Date()): boolean {
  const times = startTimes(e).map(minutes);
  if (times.length === 0) return e.date < tonightNyc(now);
  // A later set or an end time earlier on the clock than the first set is after midnight.
  const onNight = (m: number) => (m < times[0] ? m + DAY : m);
  const lastStart = onNight(times[times.length - 1]);
  const assumedEnd = lastStart >= 21 * 60 ? DAY + NIGHT_ENDS_HOUR * 60 : lastStart + 3 * 60;
  const end = e.time_end ? onNight(minutes(e.time_end)) : assumedEnd;

  const clock = now.toLocaleTimeString("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" });
  const daysSince = Math.round((Date.parse(nycToday(now)) - Date.parse(e.date)) / 86_400_000);
  return daysSince * DAY + minutes(clock) >= end;
}
