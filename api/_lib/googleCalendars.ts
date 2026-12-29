// Shows that a venue keeps in a public Google Calendar embedded in its page. The embed's own page is
// off limits to robots, so this asks Google's Calendar API, which is made for this. It needs a free
// key in GOOGLE_CALENDAR_API_KEY. Without one, these calendars stay unread.

const DAYS_AHEAD = 60;
const MAX_CALENDARS = 4;

/** The ids of the calendars that a page's HTML embeds. */
export function calendarIdsIn(html: string): string[] {
  const ids = new Set<string>();
  for (const [address] of html.matchAll(/https?:\/\/(?:www|calendar)\.google\.com\/calendar\/[^"'\s<>\\]*embed\?[^"'\s<>\\]+/gi)) {
    for (const raw of new URL(address.replace(/&amp;|&#0?38;/g, "&")).searchParams.getAll("src")) {
      // Newer embed codes write the id in base64.
      const id = raw.includes("@") ? raw : Buffer.from(raw, "base64").toString("utf8");
      if (/^[\w.+#%-]+@[\w.-]+$/.test(id) && !/#holiday@/.test(id)) ids.add(id);
    }
  }
  return [...ids].slice(0, MAX_CALENDARS);
}

type CalendarEvent = {
  status?: string;
  summary?: string;
  description?: string;
  start?: { date?: string; dateTime?: string };
  end?: { dateTime?: string };
};

const inNewYork = (stamp: string, options: Intl.DateTimeFormatOptions) =>
  new Date(stamp).toLocaleString("en-US", { timeZone: "America/New_York", ...options });
const DAY = { weekday: "long", month: "long", day: "numeric", year: "numeric" } as const;
const CLOCK = { hour: "numeric", minute: "2-digit" } as const;

/** Writes the events the way a calendar page would, for the model to read. */
export function calendarText(events: CalendarEvent[]): string {
  return events
    .filter((e) => e.status !== "cancelled" && e.summary?.trim() && (e.start?.dateTime || e.start?.date))
    .map((e) => {
      const start = e.start?.dateTime;
      const when = start
        ? `${inNewYork(start, DAY)}, ${inNewYork(start, CLOCK)}${e.end?.dateTime ? ` to ${inNewYork(e.end.dateTime, CLOCK)}` : ""}`
        : new Date(`${e.start?.date}T12:00:00Z`).toLocaleString("en-US", { timeZone: "UTC", ...DAY });
      const about = (e.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
      return [when, e.summary?.trim(), about].filter(Boolean).join("\n");
    })
    .join("\n\n");
}

/** What the calendars embedded in this page list for the coming weeks, or "" when there is nothing to read. */
export async function readGoogleCalendars(html: string, now = new Date()): Promise<string> {
  const ids = calendarIdsIn(html);
  const key = process.env.GOOGLE_CALENDAR_API_KEY;
  if (ids.length === 0) return "";
  if (!key) {
    console.warn("[pipeline] a page embeds a Google Calendar, but GOOGLE_CALENDAR_API_KEY is not set");
    return "";
  }
  const texts = await Promise.all(
    ids.map(async (id) => {
      const query = new URLSearchParams({
        singleEvents: "true",
        orderBy: "startTime",
        maxResults: "250",
        // Shows that began earlier tonight still count.
        timeMin: new Date(now.getTime() - 12 * 3_600_000).toISOString(),
        timeMax: new Date(now.getTime() + DAYS_AHEAD * 86_400_000).toISOString(),
      });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(id)}/events?${query}`, {
          headers: { "x-goog-api-key": key },
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return calendarText(((await res.json()) as { items?: CalendarEvent[] }).items ?? []);
      } catch (err) {
        console.warn(`[pipeline] Google Calendar failed: ${(err as Error).message}`);
        return "";
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return texts.filter(Boolean).join("\n\n");
}
