import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { calendarIdsIn, calendarText } from "../../api/_lib/googleCalendars";
import { getPageText } from "../../api/_lib/pipeline";

const ID = "bar123@group.calendar.google.com";
const embed = (src: string) =>
  `<iframe src="https://calendar.google.com/calendar/embed?height=600&amp;src=${src}&amp;ctz=America%2FNew_York"></iframe>`;
const gig = { summary: "The Cords", start: { dateTime: "2027-01-02T02:00:00Z" }, end: { dateTime: "2027-01-02T04:00:00Z" } };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Google Calendars on a venue's page", () => {
  it("finds the calendar's id, plain or in base64", () => {
    expect(calendarIdsIn(embed(encodeURIComponent(ID)))).toEqual([ID]);
    expect(calendarIdsIn(embed(Buffer.from(ID).toString("base64").replace(/=+$/, "")))).toEqual([ID]);
    expect(calendarIdsIn(embed(encodeURIComponent("en.usa#holiday@group.v.calendar.google.com")))).toEqual([]);
    expect(calendarIdsIn("<p>Add it to your Google Calendar</p>")).toEqual([]);
  });

  it("writes New York days and times, and leaves out what was cancelled or has no name", () => {
    expect(calendarText([gig, { ...gig, status: "cancelled" }, { start: gig.start }])).toBe(
      "Friday, January 1, 2027, 9:00 PM to 11:00 PM\nThe Cords",
    );
    expect(calendarText([{ summary: "Open Mic", start: { date: "2027-01-06" } }])).toBe("Wednesday, January 6, 2027\nOpen Mic");
  });

  const site = (status = 200) =>
    vi.fn(async (url: string) => {
      if (url.endsWith("/robots.txt")) return new Response("", { status: 404 });
      if (url.startsWith("https://www.googleapis.com/")) return Response.json({ items: [gig] }, { status });
      return new Response(`<body><p>${"A bar with music. ".repeat(20)}</p>${embed(encodeURIComponent(ID))}</body>`, { headers: { "content-type": "text/html" } });
    });

  it("reads the calendar with the key, so a thin page needs no browser", async () => {
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "secret");
    vi.stubEnv("FIRECRAWL_API_KEY", "");
    const fetchMock = site();
    vi.stubGlobal("fetch", fetchMock);
    const page = await getPageText({} as SupabaseClient, "https://cal.example/");
    expect(page.text).toContain("Friday, January 1, 2027, 9:00 PM to 11:00 PM\nThe Cords");
    expect(page.warning).toBeUndefined();
    expect(fetchMock.mock.calls.some(([url]) => url.includes("secret"))).toBe(false);
  });

  it("carries on without the key, or when Google refuses", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "");
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "");
    vi.stubGlobal("fetch", site());
    expect((await getPageText({} as SupabaseClient, "https://cal.example/")).text).not.toContain("The Cords");
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "secret");
    vi.stubGlobal("fetch", site(403));
    expect((await getPageText({} as SupabaseClient, "https://cal.example/")).text).not.toContain("The Cords");
  });
});
