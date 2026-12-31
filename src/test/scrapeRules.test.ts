import { describe, expect, it } from "vitest";
import {
  addDays,
  cleanEvents,
  deferredScrapedAt,
  dueVenuesFilter,
  extractJsonLdEvents,
  homepageSystemPrompt,
  htmlToText,
  isGrounded,
  mergeShows,
  normalizeName,
  nycToday,
  pageToText,
  repeatingDates,
  resolveSubUrls,
  showListPages,
  sitemapUrls,
  compactViewcy,
  viewcyTimesToNewYork,
} from "../../api/_lib/scrapeRules";

const music = {
  event_name: "Late Set: The Cords",
  artist_name: "The Cords",
  date: "2026-12-21",
  time_start: "9:30",
  time_end: null,
  price_type: "cover",
  price_amount: 10,
  description: null,
  event_type: "live_band",
  is_music_event: true,
};

describe("nycToday", () => {
  it("uses New York time, not UTC", () => {
    // 11:30 pm in New York on Dec 20 is already Dec 21 in UTC.
    expect(nycToday(new Date("2026-12-21T04:30:00Z"))).toBe("2026-12-20");
    expect(nycToday(new Date("2026-12-21T05:30:00Z"))).toBe("2026-12-21");
  });
});

describe("addDays", () => {
  it("crosses month and year boundaries", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("cleanEvents", () => {
  it("keeps music events and pads times", () => {
    const [e] = cleanEvents([music], "2026-12-20");
    expect(e.event_name).toBe("Late Set: The Cords");
    expect(e.time_start).toBe("09:30");
  });

  it("drops non-music, past, far-future and invalid events", () => {
    const out = cleanEvents(
      [
        { ...music, event_name: "Comedy Night", is_music_event: false },
        { ...music, date: "2026-12-19" },
        { ...music, date: "2027-12-21" },
        { ...music, event_type: "karaoke" },
        { event_name: "No date" },
      ],
      "2026-12-20",
    );
    expect(out).toEqual([]);
  });

  it("removes near-duplicates on the same date", () => {
    const out = cleanEvents([music, { ...music, event_name: "late set - the cords!" }], "2026-12-20");
    expect(out).toHaveLength(1);
  });

  it("keeps a second set that day as an extra time on the same show", () => {
    const out = cleanEvents(
      [{ ...music, time_start: "21:30", time_end: "23:00" }, { ...music, time_start: "19:00" }, { ...music, time_start: "0:30" }],
      "2026-12-20",
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ time_start: "19:00", later_times: ["21:30", "00:30"], time_end: null });
  });

  it("keeps a price and genre only when their words are on the page", () => {
    const page = "Mon Dec 21 Late Set: The Cords. Garage rock. $10 at the door. Late Set: Others";
    const [stated] = cleanEvents([{ ...music, price_text: "$10 at the door", genre_text: "garage rock" }], "2026-12-20", page);
    expect(stated).toMatchObject({ price_type: "cover", price_amount: 10, genres: ["rock"] });
    const [guessed] = cleanEvents(
      [{ ...music, price_type: "free", price_amount: null, price_text: "Free entry", genre_text: "jazz" }],
      "2026-12-20",
      page,
    );
    expect(guessed).toMatchObject({ price_type: null, price_amount: null, genres: [] });
  });

  it("fills in what a second listing of the show knows", () => {
    const [home] = cleanEvents([{ ...music, time_start: null }], "2026-12-20", "Dec 21\nLate Set: The Cords");
    const [calendar] = cleanEvents([{ ...music, price_text: "$10" }], "2026-12-20", "Dec 21\nLate Set: The Cords $10");
    expect(mergeShows([home, calendar])).toEqual([{ ...calendar, price_type: "cover", price_amount: 10 }]);
    expect(mergeShows([home])[0]).toBe(home);
  });
});

describe("grounding", () => {
  const page = "Sun Dec 21 · 9:30pm · LATE SET: The Cords (Brooklyn garage rock) $10\nMon · Café Tacvba tribute";
  it("keeps events whose name or artist appears in the page", () => {
    expect(cleanEvents([music], "2026-12-20", page)).toHaveLength(1);
    expect(isGrounded({ event_name: "Late show", artist_name: "The Cords" }, normalizeName(page))).toBe(true);
    expect(isGrounded({ event_name: "Cafe Tacvba Tribute", artist_name: null }, normalizeName(page))).toBe(true);
  });
  it("drops acts named only in captions of old photos", () => {
    const captions = "Tonight at Pete's\nPuss N Boots, 2009\nMilton, 2019";
    const act = { ...music, event_name: "Puss N Boots", artist_name: null };
    expect(cleanEvents([act], "2026-12-20", captions)).toEqual([]);
    expect(cleanEvents([act], "2026-12-20", `${captions}\nMon Dec 21 Puss N Boots 9pm`)).toHaveLength(1);
    expect(cleanEvents([act], "2026-12-20", "Mon Dec 21, Puss N Boots, 2026")).toHaveLength(1);
  });
  it("drops invented events", () => {
    const invented = { ...music, event_name: "DJ Set with DJ Spinmaster", artist_name: null };
    expect(cleanEvents([invented], "2026-12-20", page)).toEqual([]);
    expect(isGrounded({ event_name: "Live Band Night", artist_name: "The Jazz Collective" }, normalizeName(page))).toBe(false);
  });
});

describe("dueVenuesFilter", () => {
  it("uses a different wait per venue status, with quoted timestamps", () => {
    const f = dueVenuesFilter(new Date("2026-12-20T12:00:00Z"));
    expect(f).toContain('scrape_status.in.(not_started,html_scraped,extracted),or(last_scraped_at.is.null,last_scraped_at.lt."2026-12-18T12:00:00.000Z")');
    expect(f).toContain('scrape_status.eq.no_events,or(last_scraped_at.is.null,last_scraped_at.lt."2026-12-16T12:00:00.000Z")');
    expect(f).toContain('scrape_status.eq.failed,or(last_scraped_at.is.null,last_scraped_at.lt."2026-11-20T12:00:00.000Z")');
    expect(f).toContain("and(scrape_status.eq.failed,scrape_error.like.*Apify*)");
  });
});

describe("htmlToText", () => {
  const html = `<html><head><title>Pete's Candy Store</title><style>.x{}</style></head>
    <body><nav><a href="/calendar">Calendar</a> <a href="mailto:x@y.z">Email</a></nav>
    <script>var junk = 1;</script>
    <h2>Tonight</h2><p>Open mic &amp; jam&nbsp;at 8pm</p><p>Open mic &amp; jam&nbsp;at 8pm</p></body></html>`;

  it("keeps readable text and absolute links, drops scripts and styles", () => {
    const text = htmlToText(html, "https://petescandystore.com/");
    expect(text).toContain("Pete's Candy Store");
    expect(text).toContain("Calendar (https://petescandystore.com/calendar)");
    expect(text).toContain("Open mic & jam at 8pm");
    expect(text).not.toContain("junk");
    expect(text).not.toContain(".x{}");
    expect(text).not.toContain("mailto");
    // Repeated consecutive lines collapse into one.
    expect(text.match(/Open mic & jam at 8pm/g)).toHaveLength(1);
  });
});

describe("extractJsonLdEvents", () => {
  it("finds schema.org events, including nested graphs", () => {
    const html = `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
      {"@type":"MusicEvent","name":"Jazz Trio","startDate":"2026-12-22T20:00","offers":{"price":"15"},"performer":{"name":"Ana Lee"}},
      {"@type":"Organization","name":"Not an event"}]}</script>
      <script type="application/ld+json">{ broken json</script>`;
    const lines = extractJsonLdEvents(html);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("name: Jazz Trio");
    expect(lines[0]).toContain("start: 2026-12-22T20:00");
    expect(lines[0]).toContain("performer: Ana Lee");
    expect(lines[0]).toContain("price: 15");
  });

  it("puts structured data ahead of page text", () => {
    const html = `<script type="application/ld+json">{"@type":"Event","name":"DJ Night","startDate":"2026-12-23"}</script><p>Hello</p>`;
    expect(pageToText(html, "https://example.com").startsWith("Structured event data")).toBe(true);
  });
});

describe("times written in UTC", () => {
  const page = (...events: [name: string, start: string, end?: string][]) =>
    `<script type="application/ld+json">${JSON.stringify(
      events.map(([name, startDate, endDate]) => ({ "@type": "Event", name, startDate, endDate })),
    )}</script>`;

  it("moves them to New York", () => {
    // From birds-nyc.com: 7 to 9 PM and 9 to 11 PM on December 26.
    const lines = extractJsonLdEvents(
      page(
        ["David Bailis", "2026-12-27T00:00:00.000Z", "2026-12-27T02:00:00.000Z"],
        ["DJ Tres Dos", "2026-12-27T02:00:00.000Z", "2026-12-27T04:00:00.000Z"],
      ),
    );
    expect(lines).toEqual([
      "name: David Bailis | start: 2026-12-26 19:00 | end: 2026-12-26 21:00",
      "name: DJ Tres Dos | start: 2026-12-26 21:00 | end: 2026-12-26 23:00",
    ]);
  });

  it("leaves New York times and bare dates that only look like UTC", () => {
    const evening = extractJsonLdEvents(page(["Early", "2026-12-26T19:00:00Z"], ["Late", "2026-12-26T22:00:00Z", "2026-12-27T02:00:00Z"]));
    expect(evening[0]).toContain("start: 2026-12-26T19:00:00Z");
    const dates = extractJsonLdEvents(page(["Friday", "2026-12-25T00:00:00Z", "2026-12-25T00:00:00Z"]));
    expect(dates[0]).toContain("start: 2026-12-25T00:00:00Z");
    expect(extractJsonLdEvents(page(["Offset", "2026-12-26T00:30:00-05:00"]))[0]).toContain("00:30:00-05:00");
  });

  it("reads DICE's data and drops the wrong days printed beside it", () => {
    const show = (name: string, date: string, date_end: string) => ({
      name, date, date_end, perm_name: "x", timezone: "America/New_York", venue: "SILO Brooklyn ", url: "https://link.dice.fm/x",
    });
    const data = { props: { pageProps: { events: { data: [
      show("New Year's Eve: Gravagerz", "2027-01-01T02:00:00Z", "2027-01-01T09:00:00Z"),
      show("The Drop", "2027-01-21T23:30:00Z", "2027-01-22T03:00:00Z"),
    ] } } } };
    const text = pageToText(
      `<p>Fri, Jan 1</p><h2>New Year's Eve: Gravagerz</h2><p>Thu, Jan 21</p><h2>The Drop</h2>
       <script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`,
      "https://www.silobrooklyn.com/events",
    );
    expect(text).toContain("name: New Year's Eve: Gravagerz | start: 2026-12-31 21:00 | end: 2027-01-01 04:00 | place: SILO Brooklyn");
    expect(text).toContain("start: 2027-01-21 18:30");
    expect(text).not.toContain("Fri, Jan 1");
    expect(text).toContain("Thu, Jan 21");
  });
});

describe("viewcyTimesToNewYork", () => {
  const page = (...times: string[]) =>
    times.map((t) => `[**A Band**](https://www.viewcy.com/event/a_band)\n\n${t}`).join("\n\n");

  it("moves UTC times to New York, onto the previous day when needed", () => {
    // Barbès on Dec 23, Dec 26 and New Year's Eve 2026, as Firecrawl read them.
    const out = viewcyTimesToNewYork(
      page("Thu, Dec 24 2026 3:00AM - 4:55AM", "Sat, Dec 26 2026 11:00PM - 0:30AM", "Fri, Jan 01 2027 1:00AM - 7:00AM"),
    );
    expect(out).toContain("Wed, Dec 23, 2026 10:00 PM - 11:55 PM");
    expect(out).toContain("Sat, Dec 26, 2026 6:00 PM - 7:30 PM");
    expect(out).toContain("Thu, Dec 31, 2026 8:00 PM - 2:00 AM");
  });

  it("follows daylight saving time", () => {
    expect(viewcyTimesToNewYork(page("Thu, Jul 08 2027 2:00AM"))).toContain("Wed, Jul 7, 2027 10:00 PM");
  });

  it("leaves times alone when they are already in New York time", () => {
    const text = page("Wed, Dec 23 2026 7:00PM - 9:30PM", "Wed, Dec 23 2026 10:00PM - 11:55PM");
    expect(viewcyTimesToNewYork(text)).toBe(text);
  });

  it("leaves other calendars alone", () => {
    const text = "Late Set\nThu, Dec 24 2026 1:00AM - 3:00AM";
    expect(viewcyTimesToNewYork(text)).toBe(text);
  });
});

describe("compactViewcy", () => {
  const show = (title: string, about: string, when: string) =>
    `[![](https://www.viewcy.com/image.jpg)](https://www.viewcy.com/event/x)\n\n[**${title}**](https://www.viewcy.com/event/x)\n\n${about}\n\n${when}\n\n[Tickets](https://www.viewcy.com/event/x)\n\n`;

  it("puts each show's own date right above its name", () => {
    const out = compactViewcy(
      `Suggested donation $20\n\n${show("Duo", "Irish music.", "Mon, Dec 28, 2026 7:00 PM - 8:30 PM")}${show("Collective", "Drums.", "Mon, Dec 28, 2026 9:00 PM - 11:55 PM")}`,
    );
    expect(out).toContain("Suggested donation $20");
    expect(out).toContain("Date: Mon, Dec 28, 2026 7:00 PM - 8:30 PM\nShow: Duo\nAbout: Irish music.");
    expect(out).toContain("Date: Mon, Dec 28, 2026 9:00 PM - 11:55 PM\nShow: Collective\nAbout: Drums.");
    expect(out).not.toContain("image.jpg");
  });

  it("shortens a long description but keeps its times and prices", () => {
    const about = `${"Long story. ".repeat(100)}Live music 10pm to 2am. $25 at the door.`;
    const out = compactViewcy(show("New Year's Eve", about, "Thu, Dec 31, 2026 8:00 PM - 2:00 AM"));
    expect(out).toContain("Times and prices: Live music 10pm to 2am.  $25 at the door");
    expect(out.length).toBeLessThan(500);
  });

  it("leaves other pages alone", () => {
    expect(compactViewcy("Late Set\nThu, Dec 24 2026 9:00PM")).toBe("Late Set\nThu, Dec 24 2026 9:00PM");
  });
});

describe("deferredScrapedAt", () => {
  it("makes a skipped venue due again in one day, whatever its status", () => {
    const now = new Date("2026-12-24T21:00:00Z");
    expect(deferredScrapedAt("extracted", now)).toBe("2026-12-23T21:00:00.000Z");
    expect(deferredScrapedAt("no_events", now)).toBe("2026-12-21T21:00:00.000Z");
    expect(deferredScrapedAt("failed", now)).toBe("2026-11-25T21:00:00.000Z");
  });
});

describe("showListPages", () => {
  it("picks the pages named after shows, on the same site only", () => {
    const base = "https://www.casanaranyc.com/";
    const urls = ["events", "homepage", "gallery", "menu", "music", "private-events", "event-rentals", "blog/2026/live-music-guide", "events/dj-big-vic.html"];
    expect(showListPages([...urls.map((u) => base + u), "https://other.com/events", "nonsense"], base)).toEqual([`${base}events`, `${base}music`]);
  });

  it("reads the addresses in a sitemap", () => {
    expect(sitemapUrls("<urlset><url><loc>https://a.com/events</loc></url><url><loc><![CDATA[https://a.com/x?a=1&amp;b=2]]></loc></url></urlset>")).toEqual([
      "https://a.com/events",
      "https://a.com/x?a=1&b=2",
    ]);
  });
});

describe("resolveSubUrls", () => {
  it("resolves, dedupes, skips the page itself and caps the count", () => {
    const urls = resolveSubUrls(
      ["/events", "https://www.example.com/events/", "/", "/shows", "/calendar", "/extra", "javascript:void(0)"],
      "https://example.com/",
    );
    expect(urls).toEqual(["https://example.com/events", "https://example.com/shows", "https://example.com/calendar"]);
  });

  it("drops pages that never list shows and puts calendar pages first", () => {
    const urls = resolveSubUrls(
      ["/food-menu", "https://resy.com/cities/new-york-ny/venues/x", "/upstairs", "/faq", "/live-music/", "/private-events"],
      "https://example.com/",
    );
    expect(urls).toEqual(["https://example.com/live-music/", "https://example.com/upstairs"]);
  });
});

describe("prompts", () => {
  it("states today's date and the missing-year rule", () => {
    const p = homepageSystemPrompt("2026-12-20");
    expect(p).toContain("Today is 2026-12-20 in New York City");
    expect(p).toContain("otherwise use next year");
    expect(p).toContain("Broadway");
  });
});

describe("karaoke by the room", () => {
  const nights = ["2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04"].map((date) => ({
    event_name: "Karaoke", date, event_type: "live_band", is_music_event: true, when_text: "daily",
  }));
  const page = "Karaoke daily, December 31, January 1, January 2, January 3, January 4.";

  it("isn't a show when the page rents private rooms every day", () => {
    expect(cleanEvents(nights, "2026-12-29", `${page} Private karaoke rooms`)).toEqual([]);
    expect(cleanEvents(nights, "2026-12-29", page)).toHaveLength(5);
    expect(cleanEvents(nights.slice(0, 2), "2026-12-29", `${page} Private karaoke rooms`)).toHaveLength(2);
  });

  it("isn't a night out under another name, or with room rates", () => {
    const named = nights.map((n) => ({ ...n, event_name: "Karaoke Night" }));
    expect(cleanEvents(named, "2026-12-29", `${page} Karaoke Night. Room Packages`)).toEqual([]);
    expect(cleanEvents(named.slice(0, 1), "2026-12-29", `${page} Karaoke Night. Room Packages`)).toHaveLength(1);
  });
});

describe("a minimum for some nights only", () => {
  const page = "Tuesday, December 29\nMadame Daley\nFriday, January 1\nFlying Ivories\nLive Music 7 Nights a Week. For Friday and Saturday evenings beginning at 8:00 PM, there is a $50 per person food and beverage minimum, before tax and gratuity.";
  const read = (event_name: string, date: string, price_text: string) =>
    cleanEvents([{ event_name, date, event_type: "live_band", is_music_event: true, price_text, price_type: "ticketed", price_amount: 50 }, { event_name: "Flying Ivories", date: "2027-01-01", event_type: "live_band", is_music_event: true }], "2026-12-29", page)[0];

  it("is never the price of a show, in any wording the model copies", () => {
    for (const words of ["$50", "$50 per person", "$50 per person food and beverage minimum"])
      expect(read("Madame Daley", "2026-12-29", words)).toMatchObject({ price_type: null, price_amount: null });
  });

  it("isn't asked for on a Tuesday", () => {
    expect(read("Madame Daley", "2026-12-29", "$50 per person food and beverage minimum").minimum_spend_required).toBeFalsy();
  });
});

describe("weekly nights put on the wrong day (check of December 30)", () => {
  const read = (event_name: string, date: string, page: string, more: object = {}) =>
    cleanEvents([{ event_name, date, event_type: "live_band", is_music_event: true, ...more }], "2026-12-30", page);

  it("reads the weekday in 'Sundays from 5pm, starting December 6', even when the page writes the model's date for something else", () => {
    const page = "New Year's Eve, December 31. Elsie Rewind. Sundays from 5pm, starting December 6. Free with RSVP.";
    const out = read("Elsie Rewind", "2026-12-31", page, { event_type: "dj", when_text: "Sundays from 5pm, starting December 6" });
    expect(out.map((e) => e.date)).toEqual(["2027-01-03"]);
  });

  it("leaves a night that starts later to the date the model read", () => {
    const page = "Salsa Social. Sundays from 5pm, starting January 17.";
    const out = read("Salsa Social", "2027-01-17", page, { when_text: "Sundays from 5pm, starting January 17" });
    expect(out.map((e) => e.date)).toEqual(["2027-01-17"]);
  });

  it("knows that a start in January is still to come at the end of December", () => {
    expect(repeatingDates("Sundays from 5pm, starting January 17", "2026-12-30")).toBeNull();
    expect(repeatingDates("Sundays from 5pm, starting December 6", "2027-01-05")).toEqual(["2027-01-10"]);
  });

  it("doesn't turn a night of some weeks into one of every week", () => {
    for (const when of ["1st & 3rd Mondays at 8pm", "Mondays from 8pm, starting January 18", "Mondays starting 1/18", "Every Monday except holidays", "select Mondays"])
      expect(read("Salsa Social", "2027-01-18", `Salsa Social\n${when}`).map((e) => e.date)).toEqual(["2027-01-18"]);
  });

  it("still reads 'every Friday' when the words after it only give a time", () => {
    for (const words of ["Every Friday starting at 8pm", "Every Friday until 2am", "Every Friday at 8pm. First drink free"])
      expect(read("Sunset Jazz", "2026-12-30", `Sunset Jazz\n${words}`).map((e) => e.date)).toEqual(["2027-01-01"]);
  });

  it("uses the weekday beside the name when the model quotes none", () => {
    const page = "Open Wednesday to Sunday.\n\nSunset Jazz\nAlways free and open to the community, every Friday at 8pm.";
    expect(read("Sunset Jazz", "2026-12-30", page).map((e) => e.date)).toEqual(["2027-01-01"]);
    const list = "Friday\nLive DJ Night with drinks\nSaturday\nSing Along Brunch\nBottomless mimosas and throwback karaoke";
    expect(read("Sing Along Brunch", "2027-01-01", list).map((e) => e.date)).toEqual(["2027-01-02"]);
  });

  it("lists no night for a show whose page gives it no day, whatever the opening hours say", () => {
    const filler = "Drinks, food and good company in the heart of Queens. ".repeat(8);
    const page = `Come for a Soul to Soul session, and ask us when the band plays next. ${filler} Hours: Friday 6pm to 4am. Saturday 6pm to 4am.`;
    expect(read("Soul to Soul session", "2027-01-02", page)).toEqual([]);
    expect(read("Soul to Soul session", "2027-01-02", `Saturday: Soul to Soul session. ${filler}`)).toHaveLength(1);
  });

  it("doesn't take a bar's opening hours for a set", () => {
    const page = "Live music every Sunday. Sunday 12pm to 3am";
    expect(read("Live music", "2027-01-03", page, { when_text: "every Sunday", time_start: "12:00", time_end: "03:00" })[0]).toMatchObject({ time_start: null, time_end: null });
    expect(read("Live music", "2027-01-03", page, { when_text: "every Sunday", time_start: "14:00", time_end: "17:00" })[0]).toMatchObject({ time_start: "14:00", time_end: "17:00" });
  });
});
