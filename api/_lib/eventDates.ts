// How an event with several dates is listed: once, with its dates. Shared by the app and the pages in api/.

import { addDays } from "./scrapeRules.js";

/** Each event once, with all its dates from the list. Keeps the list's order, by first date. */
export function byEvent<T extends { id: string; recurring_id?: string | null }>(shows: T[]): T[][] {
  const events = new Map<string, T[]>();
  for (const e of shows) {
    const key = e.recurring_id ?? e.id;
    const dates = events.get(key);
    if (dates) dates.push(e);
    else events.set(key, [e]);
  }
  return [...events.values()];
}

const inWords = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { ...options, timeZone: "UTC" });

/**
 * "Every Tuesday, listed until February 2", "Every night, listed until January 3" or "9 dates, listed until January 27".
 * It can go on after that: "listed" is as far as we know. Says "every" only when no date in between is missing.
 * Empty for a single date.
 */
export function repeatsInWords(all: string[]): string {
  const dates = [...new Set(all)].sort();
  if (dates.length < 2) return "";
  const until = `listed until ${inWords(dates.at(-1)!, { month: "long", day: "numeric" })}`;
  const isEvery = (days: number) => dates.every((d, i) => i === 0 || d === addDays(dates[i - 1], days));
  // Two dates a week apart could be a coincidence.
  if (dates.length > 2 && isEvery(1)) return `Every night, ${until}`;
  if (dates.length > 2 && isEvery(7)) return `Every ${inWords(dates[0], { weekday: "long" })}, ${until}`;
  return `${dates.length} dates, ${until}`;
}
