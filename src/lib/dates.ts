// Date helpers for the event filters. Listings are New York events, so "today" is always
// New York's date, whatever time zone the visitor's device is in.

export const NYC_TZ = "America/New_York";

/** Today's date in New York as YYYY-MM-DD. */
export function nycToday(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: NYC_TZ });
}

/** A night out runs past midnight, so "tonight" lasts until this hour in New York. */
const NIGHT_ENDS_HOUR = 4;

/** The date of the current night out: until 4 AM it is still the evening before. */
export function nycTonight(now: Date = new Date()): string {
  return nycToday(new Date(now.getTime() - NIGHT_ENDS_HOUR * 3_600_000));
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDaysISO(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
