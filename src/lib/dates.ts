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

/** 0 = Sunday ... 6 = Saturday, for a YYYY-MM-DD date. */
export function weekday(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Friday to Sunday of the weekend people mean: on Friday or Saturday it starts today,
 * Monday to Thursday it is the coming weekend, and on Sunday (when "tonight" already
 * covers the rest of this one) it is next weekend.
 */
export function weekendRange(today: string): { start: string; end: string } {
  const day = weekday(today);
  if (day === 0) return { start: addDaysISO(today, 5), end: addDaysISO(today, 7) };
  if (day === 5 || day === 6) return { start: today, end: addDaysISO(today, 7 - day) };
  return { start: addDaysISO(today, 5 - day), end: addDaysISO(today, 7 - day) };
}

/** "Next weekend" on Sundays, "This weekend" otherwise. */
export function weekendLabel(today: string): string {
  return weekday(today) === 0 ? "Next weekend" : "This weekend";
}

export type DatePreset = "tonight" | "tomorrow" | "weekend" | "any";

export function presetRange(preset: DatePreset, today: string): { date: string | null; dateEnd: string | null } {
  switch (preset) {
    case "tonight":
      return { date: today, dateEnd: null };
    case "tomorrow":
      return { date: addDaysISO(today, 1), dateEnd: null };
    case "weekend": {
      const { start, end } = weekendRange(today);
      return { date: start, dateEnd: end };
    }
    case "any":
      return { date: null, dateEnd: null };
  }
}

/** Which preset, if any, matches the current date filter. */
export function activePreset(date: string | null, dateEnd: string | null, today: string): DatePreset | null {
  for (const preset of ["tonight", "tomorrow", "weekend", "any"] as const) {
    const r = presetRange(preset, today);
    if (r.date === date && r.dateEnd === dateEnd) return preset;
  }
  return null;
}
