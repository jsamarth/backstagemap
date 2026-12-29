import { addDaysISO, NYC_TZ } from "@/lib/dates";
import { timesLabel } from "@/lib/eventFormat";
import type { EventWithVenue } from "@/types";

const escape = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r?\n|\r/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
const day = (date: string) => date.replace(/-/g, "");
const time = (clock: string) => clock.replace(/:/g, "").padEnd(6, "0");

/** A calendar event uses the listed local date, never the browser's own time zone. */
function wallTime(date: string, clock: string): string {
  // Match NYC wall time by iterating the UTC offset. It handles DST without assuming EST.
  const [y, m, d] = date.split("-").map(Number);
  const [h, min, second = 0] = clock.split(":").map(Number);
  const target = Date.UTC(y, m - 1, d, h, min, second);
  const format = new Intl.DateTimeFormat("en-CA", {
    timeZone: NYC_TZ, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  let utc = target;
  for (let i = 0; i < 4; i++) {
    const parts = Object.fromEntries(format.formatToParts(new Date(utc)).map(({ type, value }) => [type, Number(value)]));
    const actual = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    if (actual === target) break;
    utc += target - actual;
  }
  return dateStamp(new Date(utc));
}

const dateStamp = (now: Date) => now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");

/** Fold iCalendar content lines at 75 octets, without splitting a unicode code point. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let current = "", bytes = 0;
  const rows: string[] = [];
  for (const c of line) {
    const size = encoder.encode(c).length;
    if (bytes + size > 75) { rows.push(current); current = " "; bytes = 1; }
    current += c;
    bytes += size;
  }
  rows.push(current);
  return rows.join("\r\n");
}

export function makeCalendarEvent(show: EventWithVenue, now = new Date()): string {
  const times = timesLabel(show);
  const notes = [
    times ? `Listed start times: ${times} (New York time). Check the venue for the set you want.` : "Start time not listed. Check with the venue.",
    show.source_url ?? show.venues.website_url ?? "",
  ].filter(Boolean).join("\n");
  const timed = show.time_start
    ? [
        `DTSTART:${wallTime(show.date, show.time_start)}`,
        ...(show.time_end && time(show.time_end) !== time(show.time_start)
          ? [`DTEND:${wallTime(show.time_end < show.time_start ? addDaysISO(show.date, 1) : show.date, show.time_end)}`] : []),
      ]
    : [`DTSTART;VALUE=DATE:${day(show.date)}`, `DTEND;VALUE=DATE:${day(addDaysISO(show.date, 1))}`];
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BackstageMap//Music discovery//EN", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT", `UID:${escape(show.id)}@backstagemap.com`, `DTSTAMP:${dateStamp(now)}`, ...timed,
    `SUMMARY:${escape(show.event_name)}`, `LOCATION:${escape(`${show.venues.name}, ${show.venues.address}`)}`,
    `DESCRIPTION:${escape(notes)}`, "END:VEVENT", "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}

export function downloadCalendarEvent(show: EventWithVenue) {
  const url = URL.createObjectURL(new Blob([makeCalendarEvent(show)], { type: "text/calendar;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "backstagemap-show.ics";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
