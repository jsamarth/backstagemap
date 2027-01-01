import { describe, expect, it, vi } from "vitest";
import type OpenAI from "openai";
import { besideNames, checkVenue, datesNamed, dayProof, isElsewhere, judge, onPage, timeProof, timesNamed, wasRead, type Listed, type Words } from "../../api/_lib/proof";
import { quotable } from "../../api/_lib/listingFacts";

const TODAY = "2026-12-30";
const show = (extra: Partial<Listed>): Listed => ({ event_name: "Some Night", date: "2027-01-03", time_start: null, price_type: null, price_amount: null, event_type: "live_band", ...extra });
const words = (extra: Partial<Words>): Words => ({ day: [], time: [], price: [], place: [], music: "yes", musicWords: null, ...extra });
const bar = { address: "55 Bethune St, New York, NY 10014" };

describe("the day (words copied from the pages of the December 30 check)", () => {
  const day = (said: string | string[], date: string, time_start: string | null = null) => dayProof([said].flat(), { date, time_start }, TODAY);

  it.each([
    ["Sundays from 5pm, starting December 6", "2027-01-03"],
    ["every Friday at 8pm", "2027-01-01"],
    ["Thursday, Friday & Saturday", "2027-01-02"],
    ["W, Th, Fr, Su", "2026-12-31"],
    ["Thu–Sat + Holidays", "2027-01-02"],
    ["DJs Wed through Sat", "2027-01-01"],
    ["Live Dj's 7 days of the week", "2027-01-05"],
    ["Fri, Jan 1 · Olga at 10pm", "2027-01-01"],
    ["Friday January 1, 2027 at 6:30 - 8:30pm", "2027-01-01"],
    ["Jan 2-3", "2027-01-03"],
    ["December 29 - January 3", "2027-01-01"],
    ["2027-01-02T19:00", "2027-01-02"],
    ["1/3", "2027-01-03"],
    ["2 January", "2027-01-02"],
    ["1st & 3rd Mondays", "2027-01-04"],
    ["January 2027 | 5", "2027-01-05"],
  ])("%s proves %s", (said, date) => expect(day(said, date)).toBe("proven"));

  it.each([
    ["Sundays from 5pm, starting December 6", "2026-12-31"],
    ["every Friday at 8pm", "2026-12-30"],
    ["Saturday", "2027-01-01"],
    ["Fridays & Saturdays | 10pm to 2am", "2026-12-30"],
    ["Thursdays | 7pm-9pm", "2027-01-03"],
    ["Wednesday, July 16, 10 PM", "2027-01-04"],
    ["December 2026 | 5", "2027-01-05"],
    ["Sundays, starting January 17", "2027-01-03"],
    ["Sundays until September 6", "2027-01-03"],
    ["1st & 3rd Mondays", "2027-01-11"],
    ["Jan 5, 2026", "2027-01-05"],
  ])("%s is another day than %s", (said, date) => expect(day(said, date)).toBe("other"));

  it("takes no day from opening hours, or from nothing", () => {
    expect(day("Thursday through Saturday we stay open until 4AM", "2027-01-02")).toBe("missing");
    expect(day([], "2027-01-02")).toBe("missing");
  });
  it("isn't sure about select nights", () => expect(day("Select Fridays", "2027-01-01")).toBe("unsure"));
  it("counts a set after midnight for the night before", () => expect(day("Fridays", "2027-01-02", "00:30")).toBe("proven"));
  it("doesn't read a time as a date", () => expect([...datesNamed("Jan 8, 7:30 PM, doors 7pm")]).toEqual(["01-08"]));
});

describe("the time", () => {
  const time = (said: string[], date: string, time_start: string) => timeProof(said, { date, time_start }, TODAY);

  it("reads start times only", () => {
    expect([...timesNamed("7-10pm")]).toContain("19:00");
    expect([...timesNamed("7-10pm")]).not.toContain("22:00");
    expect([...timesNamed("6:30 - 8:30pm")]).toEqual(["18:30"]);
    expect([...timesNamed("7-10am")]).toEqual(["07:00"]);
    expect([...timesNamed("10 - 2am")]).toEqual(["22:00"]);
    expect([...timesNamed("11 - 3pm")]).toEqual(["11:00"]);
    expect([...timesNamed("7 & 9pm")]).toEqual(["19:00", "21:00"]);
    expect([...timesNamed("7PM & 9PM")]).toEqual(["19:00", "21:00"]);
    expect([...timesNamed("Doors 7, show 8")]).toEqual(expect.arrayContaining(["19:00", "20:00"]));
    expect([...timesNamed("performs until 12:30 am")]).toEqual([]);
    expect([...timesNamed("Jan 8 $20")]).toEqual([]);
  });
  it("keeps Dizzy's weekday sets off its Sundays", () => {
    const said = ["MON-SAT 7PM & 9PM", "SUNDAY 5PM & 7:30PM"];
    expect(time(said, "2027-01-02", "19:00:00")).toBe("proven");
    expect(time(said, "2027-01-03", "19:00:00")).toBe("other");
    expect(time(said, "2027-01-03", "17:00:00")).toBe("proven");
  });
  it("never takes opening hours for a start", () => expect(time(["Doors open at 12 PM on Sundays"], "2027-01-03", "12:00:00")).toBe("missing"));
});

describe("what the rule would do", () => {
  it("holds a show at another address", () => {
    expect(isElsewhere(["Orinthology Jazz Club 6 Suydam Street, Brooklyn, NY"], bar.address)).toBe(true);
    expect(isElsewhere(["Westbeth, 55 Bethune Street"], bar.address)).toBe(false);
    expect(isElsewhere(["Main stage"], bar.address)).toBe(false);
  });
  it("holds what isn't music, but not a bare name", () => {
    const day = ["Sunday, Jan 3"];
    expect(judge(show({ event_name: "Haus Jam" }), words({ day, music: "no", musicWords: "An improvised comedy" }), bar, TODAY).hold).toEqual(["not music"]);
    expect(judge(show({}), words({ day, music: "unclear" }), bar, TODAY).hold).toEqual([]);
  });
  it("leaves a price without proof blank, and keeps the show", () => {
    const day = ["every day"];
    expect(judge(show({ price_type: "free" }), words({ day }), bar, TODAY)).toEqual({ hold: [], blank: ["price missing"] });
    expect(judge(show({ price_type: "ticketed", price_amount: 189 }), words({ day, price: ["$75 per person"] }), bar, TODAY).blank).toEqual(["price other"]);
    expect(judge(show({ price_type: "free" }), words({ day, price: ["No cover"] }), bar, TODAY).blank).toEqual([]);
  });
  it("only believes words that are on the page", () => {
    expect(onPage(["January 2027 | 5", "Mondays"], quotable("JANUARY 2027\n4\n5 Parlando"))).toEqual(["January 2027 | 5"]);
  });
});

describe("a venue", () => {
  const openai = (answers: Record<string, unknown>[][]) => {
    const create = vi.fn(async () => ({ choices: [{ message: { tool_calls: [{ type: "function", function: { name: "report_words", arguments: JSON.stringify({ shows: answers.shift() ?? [] }) } }] } }] }));
    return { client: { chat: { completions: { create } } } as unknown as OpenAI, create };
  };
  const none = { day_words: [], time_words: [], price_words: [], place_words: [], music: "yes", music_words: null };

  it("opens the show's own page when the calendar gives no day, and doesn't tell the model what we list", async () => {
    const { client, create } = openai([[{ number: 1, ...none }], [{ number: 1, ...none, day_words: ["Thursdays | 7pm-9pm"] }]]);
    const pages = [{ url: "https://bar.example/programming/", text: "Live Music (https://bar.example/event/live-music/)" }];
    const readPage = vi.fn(async () => "Live Music\nThursdays | 7pm-9pm");
    const report = await checkVenue(client, { id: "v", name: "Bar", address: null }, [show({ event_name: "Live Music" }), show({ event_name: "Live Music", date: "2026-12-31" })], { pages, raw: [] }, TODAY, readPage);
    expect(readPage).toHaveBeenCalledTimes(1);
    expect(report.shows.map((s) => s.hold)).toEqual([["day other"], []]);
    expect(JSON.stringify(create.mock.calls)).not.toContain("2027-01-03");
  });

  it("reads each date's own page when they have one each", async () => {
    const { client } = openai([[{ number: 1, ...none }], [{ number: 1, ...none, day_words: ["Jan 1"] }], [{ number: 1, ...none, day_words: ["Jan 2"] }]]);
    const pages = [{ url: "https://bar.example/shows", text: "The Trio (https://bar.example/show/trio-2027-01-01)\nThe Trio (https://bar.example/show/trio-2027-01-02)" }];
    const readPage = vi.fn(async (url: string) => `The Trio\nJan ${Number(url.slice(-2))}`);
    const report = await checkVenue(client, { id: "v", name: "Bar", address: null }, ["2027-01-01", "2027-01-02"].map((date) => show({ event_name: "The Trio", date })), { pages, raw: [] }, TODAY, readPage);
    expect(readPage).toHaveBeenCalledTimes(2);
    expect(report.shows.map((s) => s.hold)).toEqual([[], []]);
  });
});

describe("dates beside a name, on real pages", () => {
  const seen = (text: string, shows: Partial<Listed>[], of: number) => {
    const all = shows.map(show);
    return besideNames([{ url: "https://venue.example/", text }], all, TODAY)(all[of]);
  };

  // Shrine, read December 30.
  const shrine = `wednesday, december 30, 2026 9:00pm
9pm-12am - Farafina Grooves - West African
Shrine mainstay Farafina Grooves play West African music to make you dance
wednesday, december 30, 2026 12:00am
12am: DJ Awesome
One of the greats, mixing old school with new school.
saturday, january 2, 2027 10:00pm
10pm-12am: Bruff Da Crowd Pleaser - R&B / Hip Hop / Rock
saturday, january 2, 2027 12:00am
12am-3:45am: Dj Birane - Afro Fusion
Come enjoy our dance party Saturday with the world renowned Dj Birane.
sunday, january 3, 2027 4:00pm
| | January 7
Yatenga French Bistro & Bar Happy Hour 4pm-8pm (http://www.shrinenyc.com/calendar_main.php#)
images/2027/01/34105.jpg
8pm-9pm - Seth Okrend - Blues (http://www.shrinenyc.com/calendar_main.php#)
images/2027/01/34002.png
9pm-10pm - Rock'n'Roll Johnny (http://www.shrinenyc.com/calendar_main.php#)
12am: DJ Awesome (http://www.shrinenyc.com/calendar_main.php#)
| | January 8`;
  const atShrine = [
    { event_name: "Farafina Grooves", date: "2026-12-30", time_start: "21:00:00" },
    { event_name: "Bruff Da Crowd Pleaser", date: "2027-01-02", time_start: "22:00:00" },
    { event_name: "Seth Okrend", date: "2027-01-07", time_start: "20:00:00" },
    { event_name: "DJ Awesome", date: "2027-01-07", time_start: "00:00:00" },
    { event_name: "Seth Okrend", date: "2027-01-08", time_start: "20:00:00" },
    { event_name: "Rock'n'Roll Johnny", date: "2027-01-07", time_start: "21:00:00" },
  ];
  it("reads headings above the names, and every date of a DJ", () => {
    for (const i of [0, 1, 2, 3, 5]) expect(seen(shrine, atShrine, i)).toEqual({ day: true, time: true });
  });
  it("doesn't take the next heading for the show's", () => expect(seen(shrine, atShrine, 4)).toEqual({ day: false, time: false }));

  // Irving Plaza, read December 30.
  const irving = ([["The Growlers", "Sun Apr 18, 2027", "7:00PM"], ["Panchiko", "Tue Apr 20, 2027", "6:30PM"], ["Panchiko", "Wed Apr 21, 2027", "6:30PM"], ["Sasha Keable - Act Right Tour", "Sat Apr 24, 2027", "7:00PM"]] as const)
    .map(([name, day, at]) => `![](https://www.irvingplaza.com/_next/image?url=x)\n\n${name}\n\n${day}\n\n[Buy Tickets](https://www.ticketmaster.com/x)\n\nMore Info\n\n${day.slice(0, 3)}\n\n${day.slice(8, 10)}\n\nApr\n\n[${name}](https://www.ticketmaster.com/x)\n\n${at}`)
    .join("\n\n");
  const atIrving = [
    { event_name: "The Growlers", date: "2027-04-18", time_start: "19:00:00" },
    { event_name: "Panchiko", date: "2027-04-20", time_start: "18:30:00" },
    { event_name: "Panchiko", date: "2027-04-21", time_start: "18:30:00" },
    { event_name: "Sasha Keable - Act Right Tour", date: "2027-04-24", time_start: "19:00:00" },
    { event_name: "Panchiko", date: "2027-04-18", time_start: "18:30:00" },
  ];
  it("reads dates below the names, and not the date of the show before", () => {
    for (const i of [0, 1, 2, 3]) expect(seen(irving, atIrving, i)).toEqual({ day: true, time: true });
    expect(seen(irving, atIrving, 4).day).toBe(false);
  });

  it("reads a night in the same line, as at Friends and Lovers", () => {
    const text = "3rd sat - Algo Riddim with uproot andy + epic b\n4th fri - sazonao with woof + friends\n4th sat - quench with run p. + friends";
    expect(seen(text, [{ event_name: "quench with run p. + friends", date: "2027-01-23" }], 0).day).toBe(true);
    expect(seen(text, [{ event_name: "quench with run p. + friends", date: "2027-01-16" }], 0).day).toBe(false);
  });
  it("needs the model for a weekday in another line, or a page with few shows", () => {
    expect(seen("Mondays\nKaraoke\nTuesdays\nTrivia", [{ event_name: "Karaoke", date: "2027-01-04" }], 0).day).toBe(false);
    expect(seen("Jan 4\nKaraoke\nJan 5\nTrivia", [{ event_name: "Karaoke", date: "2027-01-05" }], 0).day).toBe(false);
  });
  it("reads names that run over two lines, as at LPR, and tells a day show from the night show", () => {
    const lpr = `P91 + LPR Present
The Golden Age of EDM Party
Sat January 16th, 2027
11:00PM
Main Space
Jan
16
Party Pupils Presents:
Yacht House – Day Show
Sat January 16th, 2027
1:30PM
Main Space
Jan
16
Party Pupils Presents:
Yacht House
Sat January 16th, 2027
6:00PM
Main Space
Jan
16
Rewind: 2000s Rave
Sun January 17th, 2027
8:00PM`;
    const shows = [
      { event_name: "P91 + LPR Present The Golden Age of EDM Party", date: "2027-01-16", time_start: "23:00:00" },
      { event_name: "Party Pupils Presents: Yacht House – Day Show", date: "2027-01-16", time_start: "13:30:00" },
      { event_name: "Party Pupils Presents: Yacht House", date: "2027-01-16", time_start: "18:00:00" },
      { event_name: "Rewind: 2000s Rave", date: "2027-01-17", time_start: "20:00:00" },
    ];
    for (const i of [0, 1, 2, 3]) expect(seen(lpr, shows, i)).toEqual({ day: true, time: true });
    expect(seen(lpr, [shows[0], shows[1], { ...shows[2], time_start: "13:30:00" }, shows[3]], 2)).toEqual({ day: true, time: false });
  });
  it("doesn't take the hour of the act before", () => {
    const shows = ["Alpha", "Bravo", "Charlie", "Delta"].map((event_name, i) => ({ event_name, date: "2027-01-03", time_start: `${17 + i}:00:00` }));
    const text = "Jan 3\n5pm\nAlpha\n6pm\nBravo\n7pm\nCharlie\n8pm\nDelta\nJan 4";
    expect(seen(text, shows, 3)).toEqual({ day: true, time: true });
    expect(seen(text, [...shows.slice(0, 3), { ...shows[3], time_start: "19:00:00" }], 3)).toEqual({ day: true, time: false });
  });
  it("doesn't take the day from a name that the page punctuates in its own way", () => expect(seen("Sunday **Jazz**\nEvery week", [{ event_name: "Sunday Jazz", date: "2027-01-03" }], 0).day).toBe(false));
  it("doesn't take the day from a name over two lines", () => expect(seen("The\nSunday Jazz\nEvery week", [{ event_name: "The Sunday Jazz", date: "2027-01-03" }], 0).day).toBe(false));
  it("doesn't take the day from the show's own name", () => expect(seen("Sunday Jazz\nEvery week", [{ event_name: "Sunday Jazz", date: "2027-01-03" }], 0).day).toBe(false));

  it("doesn't hold a band only because the model doesn't know it", () => {
    const day = ["Sat 9 Jan 2027"];
    const band = show({ event_name: "Boundaries", date: "2027-01-09" });
    expect(judge(band, words({ day, music: "no", musicWords: "Boundaries" }), bar, TODAY).hold).toEqual([]);
    expect(judge(band, words({ day, music: "no", musicWords: null }), bar, TODAY).hold).toEqual([]);
  });
  it("leaves a price alone that a scrape found in the venue's words", () => {
    expect(judge(show({ price_type: "free", price_confidence: "medium" }), words({ day: ["every day"] }), bar, TODAY).blank).toEqual([]);
  });
});

describe("mistakes of the trial on 304 venues, on their own words", () => {
  const nye = show({ date: "2026-12-31" });
  it("knows that New Year's Eve is a date", () => {
    expect(dayProof(["Rise to the Top This New Year’s Eve."], nye, TODAY)).toBe("proven");
    expect(dayProof(["New Year’s Eve 2027"], nye, TODAY)).toBe("proven");
    expect(dayProof(["New Year's Eve 2026"], nye, TODAY)).toBe("proven");
    expect(dayProof(["NYE 2024"], nye, TODAY)).toBe("other");
    expect(dayProof(["New Year's Day 2027"], show({ date: "2027-01-01" }), TODAY)).toBe("proven");
    expect(dayProof(["New Year's Day 2026"], show({ date: "2027-01-01" }), TODAY)).toBe("other");
    expect(dayProof(["NYE NUBLU & NUBLU CLASSIC"], show({}), TODAY)).toBe("other");
    expect(judge(show({ event_name: "New Years Eve at Studio 151", date: "2026-12-31" }), words({}), bar, TODAY).hold).toEqual([]);
  });
  it("reads dates in Spanish and a misspelled month", () => {
    expect(dayProof(["sáb 02 de ene"], show({ date: "2027-01-02" }), TODAY)).toBe("proven");
    expect(dayProof(["29 ene 2027"], show({ date: "2027-01-29" }), TODAY)).toBe("proven");
    expect(dayProof(["Febraury 6, 2027 at 7:30"], show({ date: "2027-02-06" }), TODAY)).toBe("proven");
  });
  it("takes the day from a name only when the page gives no other", () => {
    const monday = show({ event_name: "Karaoke Mondays", date: "2027-01-04" });
    expect(judge(monday, words({}), bar, TODAY).hold).toEqual([]);
    expect(judge(monday, words({ day: ["Tuesday"] }), bar, TODAY).hold).toEqual(["day other"]);
    expect(judge({ ...monday, date: "2027-01-05" }, words({}), bar, TODAY).hold).toEqual(["day missing"]);
  });
  it("reads weekends", () => {
    expect(dayProof(["every weekend night"], show({ date: "2027-01-01" }), TODAY)).toBe("proven");
    expect(dayProof(["weekend brunch"], show({ date: "2027-01-01" }), TODAY)).toBe("other");
    expect(dayProof(["every weekend"], show({ date: "2027-01-07" }), TODAY)).toBe("other");
  });
  it("sees one address in two spellings", () => {
    expect(isElsewhere(["349 W Broadway, New York"], "349 West Broadway, New York, NY 10013")).toBe(false);
    expect(isElsewhere(["31-30 Ditmars Blvd"], "3130 Ditmars Blvd, Queens, NY")).toBe(false);
    expect(isElsewhere(["12 Suydam Street", "55 Bethune Street"], bar.address)).toBe(false);
    expect(isElsewhere(["349 W Broadway"], "310 West Broadway, New York")).toBe(true);
  });
  it("calls a show not music only for words that name another kind", () => {
    const day = ["Sunday, Jan 3"];
    for (const musicWords of ["club", "Club 90s presents", "Open Mic", "live music, singing"]) expect(judge(show({}), words({ day, music: "no", musicWords }), bar, TODAY).hold).toEqual([]);
    expect(judge(show({}), words({ day, music: "no", musicWords: "storytelling show" }), bar, TODAY).hold).toEqual(["not music"]);
  });
  const prove = (text: string, names: [string, string][]) => {
    const shows = names.map(([event_name, date]) => show({ event_name, date }));
    const beside = besideNames([{ url: "https://x.com", text }], shows, TODAY);
    return shows.map((s) => beside(s).day);
  };
  it("joins a month and a day that stand on lines of their own", () => {
    const iridium = "April 2027\nBlues, Rock\n1st\nView Details\nTommy Castro & The Painkillers\nApril 2027\nJazz\n2nd\nView Details\nLindsey Webster\nApril 2027\nRock & Funk\n8th & 9th\nView Details\nQUUBE featuring Chad Wackerman\nApril 2027\nBlues & Rock\n12th\nView Details\nGreg Koch\nApril 2027\nJazz\n23rd\nView Details\nFour80East";
    expect(prove(iridium, [["Tommy Castro & The Painkillers", "2027-04-01"], ["Lindsey Webster", "2027-04-02"], ["QUUBE featuring Chad Wackerman", "2027-04-09"], ["Greg Koch", "2027-04-12"], ["Four80East", "2027-04-23"], ["Four80East", "2027-04-12"]])).toEqual([true, true, true, true, true, false]);
    const nublu = "| Wednesday |\n| January |\n| 06 |\n| |\n10pm-\nAnthony Ramos\n| Tuesday |\n| January |\n| 05 |\n| |\n7pm-\nJinyur\n| Monday |\n| January |\n| 04 |\n| |\n7pm-\nVoodoo Baby Aliens";
    expect(prove(nublu, [["Anthony Ramos", "2027-01-06"], ["Jinyur", "2027-01-05"], ["Voodoo Baby Aliens", "2027-01-04"], ["Jinyur", "2027-01-06"]])).toEqual([true, true, true, false]);
  });
  it("reads a calendar that is one long line of links", () => {
    const l = "(https://calendar.houseofyes.org/a-long-address-of-an-event)";
    const page = `HOUSE OF YES x I FEEL PRESENT: FROZEN FANTASIES Sat, Jan 30 | 10:00 PM ${l} House of Grooves Fri, Feb 5 | 10:00 PM ${l} FUTCH Sat, Feb 13 | 10:00 PM ${l} Glitterbox NYC Sat, Feb 20 | 10:00 PM ${l} FUTCH Fri, Mar 19 | 10:00 PM ${l}`;
    expect(prove(page, [["FUTCH", "2027-02-13"], ["FUTCH", "2027-03-19"], ["FUTCH", "2027-02-05"], ["Glitterbox NYC", "2027-02-20"]])).toEqual([true, true, false, true]);
  });
  it("reads the days in the line of the name", () => {
    expect(prove("HAPPENINGS\nLive Music Every Friday, Saturday & Sunday!\nWeekly Specials", [["Live Music", "2027-01-03"], ["Live Music", "2027-01-04"]])).toEqual([true, false]);
  });
  it("reads dates without spaces, dotted hours and doors", () => {
    expect(dayProof(["31December2026"], nye, TODAY)).toBe("proven");
    expect(dayProof(["01January2027"], nye, TODAY)).toBe("other");
    const at9 = { date: "2026-12-31", time_start: "21:00" };
    for (const t of ["Doors Open 9 PM", "9 p.m. to 1 a.m."]) expect(timeProof([t], at9, TODAY)).toBe("proven");
    expect(timeProof(["@9.30pm"], { ...at9, time_start: "21:30" }, TODAY)).toBe("proven");
    expect(timeProof(["Open 9 PM to 4 AM"], at9, TODAY)).toBe("missing");
  });
  it("reads a numbered street in words, and St. Marks", () => {
    expect(isElsewhere(["92 Ninth Avenue at 16th Street"], "92 9th Ave, New York")).toBe(false);
    expect(isElsewhere(["94 St. Marks Place"], "94 St Marks Pl, New York, NY 10009")).toBe(false);
  });
  it("reads a page with the date above and below every name", () => {
    const day = (d: string, n: string) => `Jan ${d}\nJanuary ${d}, 2027\n${n}\nJanuary ${d}, 2027\nRead more`;
    const page = [day("5", "Make It with Brini Maxwell"), day("6", "Gorge Night with Jake Cornell"), day("12", "Make It with Brini Maxwell"), day("13", "Gorge Night with Jake Cornell")].join("\n");
    expect(prove(page, [["Gorge Night with Jake Cornell", "2027-01-06"], ["Gorge Night with Jake Cornell", "2027-01-13"], ["Make It with Brini Maxwell", "2027-01-12"], ["Make It with Brini Maxwell", "2027-01-13"]])).toEqual([true, true, true, false]);
  });
  it("leaves out a listing that the latest read didn't find", () => {
    const raw = [{ event_name: "KARAOKE TREMENDOUS", date: "2027-02-05", when_text: "Feb 05" }, { event_name: "Jazz Night", date: "2027-01-04", when_text: "Mondays" }];
    expect(wasRead(show({ event_name: "Karaoke Tremendous", date: "2027-02-05" }), raw)).toBe(true);
    expect(wasRead(show({ event_name: "Karaoke Tremendous", date: "2027-02-12" }), raw)).toBe(false);
    expect(wasRead(show({ event_name: "Jazz Night", date: "2027-01-11" }), raw)).toBe(true);
    expect(wasRead(show({ event_name: "Axel Tosca" }), raw)).toBe(false);
    const run = [{ event_name: "Stella Cole", date: "2027-01-12", when_text: "Jan 12 - Jan 17" }];
    expect(wasRead(show({ event_name: "Stella Cole", date: "2027-01-15" }), run)).toBe(true);
    expect(wasRead(show({ event_name: "Stella Cole", date: "2027-01-18" }), run)).toBe(false);
  });
});
