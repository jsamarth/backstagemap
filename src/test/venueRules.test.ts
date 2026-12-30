import { describe, expect, it } from "vitest";
import { isNotAShow, isWrongNight } from "../../api/_lib/listingFacts";
import { cleanEvents, repeatingDates, runDates, spellOutClub } from "../../api/_lib/scrapeRules";
import { isReread, entriesIn, placeCheck, scheduleOf, startPage, trustedText } from "../../api/_lib/venueRules";

const HI_NOTE = "a76dcff0-b6f3-4e60-a2f0-73caeb768bc4";
const CANDLELIGHT = "1153c123-200f-4c50-a699-3b6d5f780a95";
const SULTAN_ROOM = "3389e3d9-94a8-4d43-a487-0d3f52c83c08";

const TODAY = "2026-12-26";
const show = (event_name: string, more: object = {}) => ({
  event_name, date: "2026-12-30", event_type: "live_band", is_music_event: true, ...more,
});
const names = (events: { event_name?: string }[]) => events.map((e) => e.event_name);

describe("radio programs", () => {
  const schedule = [
    "The Booth", "The Room", "Schedule", "Sat, Dec 26, 2026",
    "8:00 PM EST", "–", "to", "10:00 PM EST", "Live", "Vibes by Law", "with", "RHETLAW", "The Booth",
    "10:00 PM EST", "–", "to", "12:00 AM EST", "The Nurse Will See You Now", "with", "DJ Nacht Nurse", "Radio",
    "Wed, Dec 30, 2026",
    "8:00 PM EST", "–", "to", "10:00 PM EST", "The Exchange", "with", "TanBoe", "The Room",
  ].join("\n");

  it("keeps only what is in the room with an audience", () => {
    expect(entriesIn("The Room", schedule)).toBe(
      "Wed, Dec 30, 2026\n8:00 PM EST\n–\nto\n10:00 PM EST\nThe Exchange\nwith\nTanBoe\nThe Room",
    );
    const raw = [show("Vibes by Law"), show("The Nurse Will See You Now"), show("The Exchange")];
    expect(names(cleanEvents(raw, TODAY, trustedText(HI_NOTE, schedule)))).toEqual(["The Exchange"]);
    expect(trustedText("another venue", schedule)).toBe(schedule);
  });

  it("drops a program that runs all day, but not a show with an odd end time", () => {
    const raw = [show("Staff Picks", { time_start: "00:00", time_end: "00:00" }), show("Trio", { time_start: "20:00", time_end: "00:00" })];
    expect(names(cleanEvents(raw, TODAY))).toEqual(["Trio"]);
  });
});

describe("shows at another place", () => {
  const known = [
    { id: "vitus", name: "Saint Vitus Bar", address: "428 Troutman St, Brooklyn, NY 11237" },
    { id: "eye", name: "TV Eye", address: "16-47 Weirfield St, Ridgewood, NY 11385" },
    { id: "else", name: "Elsewhere", address: "599 Johnson Ave, Brooklyn, NY 11237" },
    { id: "zone", name: "Zone One", address: "599 Johnson Ave #1, Brooklyn, NY 11237" },
  ];

  it("drops a show at another venue we know", () => {
    const isHere = placeCheck({ id: "vitus", name: "Saint Vitus Bar" }, known);
    expect(isHere({ event_name: "Teenage Wrist", place: "tv eye" })).toBe(false);
    expect(isHere({ event_name: "Teenage Wrist", place: "TV Eye, Ridgewood" })).toBe(false);
    expect(isHere({ event_name: "Obituary", place: "Saint Vitus Bar" })).toBe(true);
    expect(isHere({ event_name: "Obituary", place: null })).toBe(true);
    expect(isHere({ event_name: "Obituary", place: "main stage" })).toBe(true);
  });

  it("keeps rooms in the same building, and everything when the venue list is missing", () => {
    expect(placeCheck({ id: "else", name: "Elsewhere" }, known)({ event_name: "Flurry", place: "Zone One" })).toBe(true);
    expect(placeCheck({ id: "vitus", name: "Saint Vitus Bar" }, [])({ event_name: "Flurry", place: "TV Eye" })).toBe(true);
  });

  it("sorts a calendar shared by several clubs", () => {
    const clubs = [
      { id: "smalls", name: "Smalls Jazz Club", address: "183 W 10th St, New York, NY 10014" },
      { id: "mezzrow", name: "Mezzrow", address: "163 W 10th St, New York, NY 10014" },
      { id: "jazzcultural", name: "Jazzcultural", address: "349 W 46th St, New York, NY 10036" },
    ];
    const places = ["Live at Smalls", "Live at Mezzrow", "live at jazzcultural"];
    const at = (i: number) => places.map((place) => placeCheck(clubs[i], clubs)({ event_name: "Trio", place }));
    expect([0, 1, 2].map(at)).toEqual([[true, false, false], [false, true, false], [false, false, true]]);
  });

  it("lists nothing at karaoke by the room", () => {
    const at = (name: string) => placeCheck({ id: "x", name }, [])({ event_name: "Karaoke", place: null });
    expect(at("97 Happy KTV")).toBe(false);
    expect(at("AUX Karaoke Box")).toBe(false);
    expect(at("Karaoke Cave")).toBe(true);
  });

  it("reads a venue again only until it has been read under the new rules", () => {
    const pinkFrog = "2b45c36b-6761-463f-9e09-114443f73291";
    expect(isReread({ id: pinkFrog, last_scraped_at: "2026-12-29T21:25:21Z" })).toBe(true);
    expect(isReread({ id: pinkFrog, last_scraped_at: "2026-12-30T05:00:00Z" })).toBe(false);
    expect(isReread({ id: "x", last_scraped_at: "2026-12-29T21:25:21Z" })).toBe(false);
  });

  it("gives no time rather than an unlikely midnight", () => {
    const at = (more: object, page: string) => cleanEvents([show("Trio", { time_start: "00:00", ...more })], TODAY, page)[0].time_start;
    expect(at({}, "Dec 30\nTrio")).toBeNull();
    expect(at({ when_text: "Dec 30, 12 AM" }, "Dec 30, 12 AM\nTrio")).toBe("00:00");
  });

  it("knows the venues that need their own rule", () => {
    const candlelight = placeCheck({ id: CANDLELIGHT, name: "Candlelight Concerts" }, known);
    const page = "Candlelight: Vivaldi St. Ann & the Holy Trinity Church 4.8\nCandlelight: ABBA Sony Hall 4.8\nCandlelight: Queen\nTonight";
    const raw = [
      show("Candlelight: Vivaldi", { place_text: "St. Ann & the Holy Trinity Church" }),
      show("Candlelight: ABBA", { place_text: "Sony Hall" }),
      show("Candlelight: Queen", { place_text: null }),
    ];
    expect(names(cleanEvents(raw, TODAY, page, { isHere: candlelight }))).toEqual(["Candlelight: Vivaldi"]);
    const sultan = placeCheck({ id: SULTAN_ROOM, name: "The Sultan Room" }, known);
    expect(sultan({ event_name: "Xanadu NYE: Fabulous Apocalypse", place: null })).toBe(false);
    expect(sultan({ event_name: "Zestyworld", place: null })).toBe(true);
  });
});

describe("listings that aren't shows", () => {
  it("spots headings and notices", () => {
    for (const name of ["This Week’s Lineup", "Open for Cocktails", "Closed", "Superbowl watch party", "tickets", "Live music and DJs when scheduled", "Game Day", "Mahjong & Martinis", "Music Bingo Tuesdays", "Frozen Movie Screening & Sing-Along"]) {
      expect(isNotAShow(name)).toBe(true);
    }
    for (const name of ["Live Music", "Open Decks w/ Steen"]) expect(isNotAShow(name)).toBe(false);
  });

  it("spots a weekly night on the wrong day", () => {
    expect(isWrongNight("FRIDAY NIGHT LIVE MUSIC NY", "2026-12-30")).toBe(true);
    expect(isWrongNight("FRIDAY NIGHT LIVE MUSIC NY", "2027-01-01")).toBe(false);
    expect(isWrongNight("Friday Night Late Set", "2027-01-02")).toBe(false);
    expect(isWrongNight("Friday Artist Showcase @ Unveiled", "2027-01-06")).toBe(true);
    expect(isWrongNight("Friday Artist Showcase @ Unveiled", "2027-01-08")).toBe(false);
    expect(isWrongNight("THURSDAY: Full City Devolucion", "2027-01-19")).toBe(false);
    expect(isWrongNight("Karaoke Wednesday", "2027-01-04")).toBe(true);
    expect(isWrongNight("Latin Wednesdays", "2026-12-28")).toBe(true);
    expect(isWrongNight("Latin Wednesdays", "2026-12-30")).toBe(false);
    expect(isWrongNight("Happy Mondays", "2026-12-30")).toBe(false);
    expect(isWrongNight("LoFi Jazz Remix Night – Every Monday", "2027-01-02")).toBe(true);
    expect(isWrongNight("WEDNESDAY OPEN DECKS", "2027-01-04")).toBe(true);
  });
});

describe("nights that repeat", () => {
  it("works out the dates", () => {
    expect(repeatingDates("1st & 3rd Mondays of the month at 7 PM", TODAY)).toEqual(["2027-01-04", "2027-01-18"]);
    expect(repeatingDates("every second and fourth Tuesday", TODAY)).toEqual(["2027-01-12", "2027-01-26"]);
    expect(repeatingDates("last Friday of the month", TODAY)).toEqual(["2027-01-29"]);
    expect(repeatingDates("Mondays, 7 PM", TODAY)).toEqual(["2026-12-28"]);
    expect(repeatingDates("saturday", TODAY)).toEqual([TODAY]);
    expect(repeatingDates("every Wednesday - Saturday", TODAY)).toEqual([TODAY, "2026-12-30", "2026-12-31", "2027-01-01"]);
    expect(repeatingDates("Fri & Sat, 9 PM", TODAY)).toEqual([TODAY, "2027-01-01"]);
    expect(repeatingDates("Sun-Thu", TODAY)).toHaveLength(5);
  });

  it("leaves real dates alone", () => {
    for (const when of ["Mon, Jan 4", "Mon 1/4", "Monday 4", "Mondays in January", "nightly", "Sun Mon Tue Wed", "Fri: 9 PM, Sat"]) {
      expect(repeatingDates(when, TODAY)).toBeNull();
    }
  });

  const dates = (raw: object, page: string, venueId = "") =>
    cleanEvents([raw], TODAY, page, { scheduleOf: (name) => scheduleOf(venueId, name) }).map((e) => e.date);

  it("moves a night that the model put on the day we read the page", () => {
    const jam = show("Old-Thyme Jam", { date: TODAY, time_start: "19:00", when_text: "Monday" });
    const page = "Monday\nOld-Thyme Jam\n7 PM\nTuesday\nTrivia Night";
    expect(dates(jam, page)).toEqual(["2026-12-28"]);
    // Idaho's jam is only on some Mondays.
    expect(dates(jam, page, "b9926b6e-e91a-42ba-b04c-82e4f7788718")).toEqual(["2027-01-04", "2027-01-18"]);
  });

  it("lists a night once when two pages name it differently", () => {
    const check = { scheduleOf: (name: string) => scheduleOf("b9926b6e-e91a-42ba-b04c-82e4f7788718", name) };
    const raw = ["Old-Thyme Jam", "Open Old-Time Jam Session"].map((name) => show(name, { time_start: "19:00" }));
    const jams = cleanEvents(raw, TODAY, "Old-Thyme Jam\nOpen Old-Time Jam Session", check);
    expect(jams.map((e) => `${e.event_name} ${e.date}`)).toEqual(["Old-Thyme Jam 2027-01-04", "Old-Thyme Jam 2027-01-18"]);
  });

  it("puts Desert 5 Spot's Sunday classes on Sunday", () => {
    const desert = "ca06d06b-c170-44c0-98ee-64325a64a48d";
    expect(dates(show("BUCKAROO", { date: "2026-12-31" }), "SUNDAYS\nBUCKAROO", desert)).toEqual(["2026-12-27"]);
    expect(dates(show("BABY BUCK LINE DANCING", { date: "2026-12-30" }), "Dec 30\nBABY BUCK LINE DANCING", desert)).toEqual(["2026-12-30"]);
  });

  it("lists no music on a day that the page doesn't name", () => {
    const night = (name: string, more = {}) => show(name, { date: "2026-12-29", ...more });
    // Radegast got a show on whichever day we read its page.
    const radegast = "LIVE MUSIC FIVE DAYS A WEEK. NO COVER.\nFor Saturday Reservations";
    expect(dates(night("LIVE MUSIC", { when_text: "FIVE DAYS A WEEK" }), radegast)).toEqual([]);
    expect(dates(night("LIVE MUSIC", { date: TODAY }), radegast)).toEqual([]);
    expect(dates(night("DJs"), "Cocktails and DJs")).toEqual([]);
    expect(dates(night("DJs"), "Dec 29\nDJs")).toEqual(["2026-12-29"]);
    expect(dates(night("DJs"), "29\nDJs")).toEqual(["2026-12-29"]);
    expect(dates(night("Live Jazz", { when_text: "nightly" }), "Live Jazz nightly")).toEqual(["2026-12-29"]);
    expect(dates(night("Rock the Bronx"), "Rock the Bronx\nThe Word: January 14, 2027")).toEqual([]);
    expect(dates(night("Trio"), "Trio\nJan 8 Quartet 29 Main St")).toEqual([]);
    expect(dates(night("Trio"), "28 Quartet\n29 Trio")).toEqual(["2026-12-29"]);
    expect(dates(night("Trio", { when_text: "after Christmas" }), "Trio after Christmas")).toEqual(["2026-12-29"]);
    expect(dates(night("DJs", { when_text: "every Wednesday - Saturday" }), "DJs every Wednesday - Saturday")).toHaveLength(4);
  });

  it("doesn't take opening hours for the days of live music", () => {
    const hours = "Simple Italian cooking and live jazz.\n" + "Our pasta is made by hand every morning in our own kitchen. ".repeat(3) + "\nVisit us\nMon-Thu: 5:30pm-10pm\nFri: 5:30pm-11pm";
    const jazz = (more: object) => show("Live Jazz", { date: "2026-12-29", time_start: "17:30", ...more });
    expect(dates(jazz({ when_text: "Mon-Thu" }), hours)).toEqual([]);
    expect(dates(jazz({ date: "2027-01-01" }), hours)).toEqual([]);
    expect(dates(jazz({ when_text: "Mon-Thu" }), "Live Jazz\nMon-Thu: 5:30pm-10pm")).toHaveLength(4);
  });

  it("lists a party that ends after midnight on one night", () => {
    const range = { date: "2027-01-08", when_text: "January 8, 2027 - January 9, 2027" };
    const page = "Emo Party January 8, 2027 - January 9, 2027";
    expect(dates(show("Emo Party", { ...range, time_start: "22:00" }), page)).toEqual(["2027-01-08"]);
    expect(dates(show("Emo Party", { ...range, date: "2027-01-09", time_start: "20:00", time_end: "02:00" }), page)).toEqual(["2027-01-08"]);
    // Two nights at a jazz club.
    expect(dates(show("Emo Party", { ...range, time_start: "19:00", time_end: "20:30" }), page)).toEqual(["2027-01-08", "2027-01-09"]);
  });

  it("moves a night whose name gives its day", () => {
    const page = "Mon, Dec 28\nLatin Wednesdays\n10pm";
    expect(dates(show("Latin Wednesdays", { date: "2026-12-28" }), page)).toEqual(["2026-12-30"]);
  });

  it("lists On The 7's music on each of its nights", () => {
    const seven = "5299898b-bf9f-4c76-b9f3-7ba42a92d55c";
    const page = "Gastropub w/ LIVE MUSIC";
    expect(dates(show(page, { date: "2026-12-28" }), page, seven)).toEqual(["2026-12-30", "2027-01-01", TODAY]);
  });

  it("keeps a date that the page writes out, or that already fits", () => {
    const trio = show("Trio", { date: "2026-12-30", when_text: "Friday" });
    expect(dates(trio, "Friday\nWed, Dec 30\nTrio")).toEqual(["2026-12-30"]);
    expect(dates(trio, "Friday\n12/30\nTrio")).toEqual(["2026-12-30"]);
    expect(dates({ ...trio, when_text: "Wednesdays" }, "Wednesdays\nTrio")).toEqual(["2026-12-30"]);
    expect(dates({ ...trio, date: "2027-01-06", when_text: "Wednesdays" }, "Wednesdays\nTrio")).toEqual(["2027-01-06"]);
    expect(dates({ ...trio, when_text: "Monday" }, "Dec 30\nTrio")).toEqual(["2026-12-30"]);
  });
});

describe("runs of several nights", () => {
  it("lists every night of a week, also over New Year", () => {
    expect(runDates("December 29 - January 3", "2026-12-29")).toEqual([
      "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03",
    ]);
    expect(runDates("Tue, Jan 12 \u2013 Sun, Jan 17, 2027 8:00 PM & 10:00 PM", "2027-01-12")).toHaveLength(6);
    expect(runDates("Tue, Jan 12 \u2013 Sun, Jan 17, 2027 8:00 PM", "2027-01-14")).toHaveLength(6);
    expect(runDates("January 5th through 7th", "2027-01-05")).toEqual(["2027-01-05", "2027-01-06", "2027-01-07"]);
    // Read during the run, after New Year.
    expect(runDates("December 29 - January 3", "2027-01-02")).toHaveLength(6);
  });

  it("only trusts the named days of a long range", () => {
    expect(runDates("Dec 28 - Feb 7", "2026-12-30")).toEqual(["2026-12-28", "2027-02-07"]);
  });

  it("leaves single days and other dates alone", () => {
    for (const when of ["Jan 5 - 8 PM", "Jan 5 - 7 & 9:30 PM", "Tue, Jan 5", "Mondays", "Jan 31 - 5", "Feb 27 - Feb 31"]) {
      expect(runDates(when, "2027-01-05")).toBeNull();
    }
    expect(runDates("Jan 12 - 17", "2027-01-05")).toBeNull();
  });

  it("saves the nights from today on, each with every set", () => {
    const page = "December 26 - January 1 Chris Potter Quartet 8 PM and 10 PM";
    const raw = ["20:00", "22:00"].map((time_start) =>
      show("Chris Potter Quartet", { date: "2026-12-28", time_start, when_text: "December 26 - January 1" }),
    );
    const out = cleanEvents(raw, "2026-12-28", page);
    expect(out.map((e) => e.date)).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"]);
    expect(out[0].later_times).toEqual(["22:00"]);
  });
});

describe("Elsewhere", () => {
  const ELSEWHERE = { id: "aa376d70-3d11-4664-88c6-21b9c8217f6b", name: "Elsewhere" };

  it("tells the model that a club night is a DJ night", () => {
    expect(spellOutClub("New Year's Day: Soul Summit - club - Full Venue")).toBe("New Year's Day: Soul Summit - DJ night - Full Venue");
    expect(spellOutClub("Dylan Brady\nclub\nFull Venue\n10:30 PM")).toContain("DJ night\nFull Venue");
    expect(spellOutClub("Birdland Jazz Club - Jan 5")).toBe("Birdland Jazz Club - Jan 5");
  });

  it("leaves out the parties it puts on at 99 Scott", () => {
    const isHere = placeCheck(ELSEWHERE, []);
    expect(isHere({ event_name: "Elsewhere Presents New Years Eve at 99 Scott: Tinzo + Jojo, DJ Minx", place: null })).toBe(false);
    expect(isHere({ event_name: "Elsewhere Presents: camoufly @ 99 Scott", place: null })).toBe(false);
    expect(isHere({ event_name: "Elsewhere New Year's Eve: San Pacho", place: "Full Venue" })).toBe(true);
  });
});

describe("shared and hidden calendars", () => {
  it("keeps only shows that the Bowery Presents calendar puts at the venue", () => {
    const isHere = placeCheck({ id: "648cd017-595d-409e-848d-d9625a9c9d68", name: "Music Hall of Williamsburg" }, []);
    expect(isHere({ event_name: "Dark Star Orchestra", place: "The Capitol Theatre" })).toBe(false);
    expect(isHere({ event_name: "Dark Star Orchestra", place: null })).toBe(false);
    expect(isHere({ event_name: "Kitchen Dwellers", place: "music hall of williamsburg" })).toBe(true);
  });

  it("starts at Smoke's ticket page", () => {
    expect(startPage("a24ac54c-8ce7-4270-a835-2527a285ea5e", "http://x")).toBe("https://tickets.smokejazz.com/");
    expect(startPage("another venue", "http://x")).toBe("http://x");
  });

  it("leaves out bowling", () => {
    for (const name of ["Family Bowl", "Open for Bowling!", "VIP Bowling Lane Add On (Ripe)"]) expect(isNotAShow(name)).toBe(true);
    expect(isNotAShow("The Dust Bowl Choir")).toBe(false);
  });
});
