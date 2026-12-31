import type OpenAI from "openai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetRobots } from "../../api/_lib/robots";
import { findPrices } from "../../api/_lib/pipeline";
import { cleanEvents, showKey, type ExtractedEvent } from "../../api/_lib/scrapeRules";
import { houseRules, housePrice, houseMinimum, explicitHouseMinimumLines, priceFromShowPage, infoPages, namesDate, showPages, showsToCheck, soldElsewhere, weekdaysIn, withSavedPrice } from "../../api/_lib/showPrices";

const TODAY = "2026-12-26";
const NOW = new Date("2026-12-26T22:00:00Z");
const show = (event_name: string, date = "2027-01-02", more: Partial<ExtractedEvent> = {}): ExtractedEvent => ({
  event_name, date, artist_name: null, time_start: null, time_end: null, description: null, event_type: "live_band", is_music_event: true,
  price_type: null, price_amount: null, price_confidence: null, price_checked_at: null, genres: [], later_times: [], ...more,
});

// Laid out like the real calendars of Mercury Lounge and The Django.
const LOUNGE = {
  url: "https://lounge.com/mercurylounge",
  text: [
    "Bowery FAQ (https://lounge.com/boweryballroom/faq/)", "Lounge FAQ (https://lounge.com/mercurylounge/faq/)",
    "The Schwegs (https://lounge.com/tm-event/the-schwegs/)", "Sat Jan 2", "Buy Tickets (https://www.ticketmaster.com/x/event/1)",
    "Two Headed Girl", "Sat Jan 2", "Details (https://lounge.com/tm-event/two-headed-girl/)",
    "DJR", "Private Events (https://lounge.com/private-events/)",
    "Night Owl", "Private Events (https://lounge.com/private-events/)",
  ].join("\n"),
};

describe("which pages to open", () => {
  it("finds each show's own page and leaves out ticket sellers and shared links", () => {
    const shows = ["The Schwegs", "Two Headed Girl", "DJR", "Night Owl"].map((n) => show(n));
    expect([...showPages(shows, [LOUNGE])]).toEqual([
      ["2027-01-02|the schwegs", "https://lounge.com/tm-event/the-schwegs/"],
      ["2027-01-02|two headed girl", "https://lounge.com/tm-event/two-headed-girl/"],
    ]);
  });
  it("picks the night's own link when a show repeats", () => {
    const text = "Duo (https://a.com/events/duo?date=2027-01-02)\nDuo (https://a.com/events/duo?date=2027-01-03)";
    expect(showPages([show("Duo", "2027-01-03")], [{ url: "https://a.com/", text }]).get("2027-01-03|duo")).toContain("2027-01-03");
  });
  it("reads only this venue's info pages on a shared site", () => {
    expect(infoPages([LOUNGE])).toEqual(["https://lounge.com/mercurylounge/faq/"]);
  });
  it("starts with shows never looked at, and skips sure prices", () => {
    const seen = show("Seen", "2026-12-27", { price_checked_at: "2026-12-25T00:00:00Z" });
    const sure = show("Sure", "2026-12-27", { price_type: "free", price_confidence: "high" });
    const fresh = show("Fresh", "2027-01-05");
    const links = new Map([seen, sure, fresh].map((e) => [showKey(e), "https://a.com/x"]));
    expect(showsToCheck([seen, sure, fresh], links).map((e) => e.event_name)).toEqual(["Fresh", "Seen"]);
  });
});

describe("prices for every show", () => {
  const LINES = [
    "Entry to The Django is $35 per person plus a two drink minimum Sunday thru Thursday.",
    "On Friday & Saturday the cover is $40 per person plus a two drink minimum.",
    "After Midnite on Saturday and Sunday, the cover is $25 per person plus a two drink minimum.",
    "Most shows are free to the public!",
  ];
  const rules = houseRules(LINES, LINES.join("\n"));
  it("follows the weekday, and leaves out part of a night or most shows", () => {
    expect(rules).toHaveLength(2);
    expect(housePrice(show("A", "2027-01-03"), rules)).toMatchObject({ price_amount: 35, price_confidence: "medium" });
    expect(housePrice(show("A", "2027-01-02"), rules)).toMatchObject({ price_amount: 40 });
  });
  it("doesn't apply to New Year's Eve, ticketed shows, or when the site disagrees with itself", () => {
    expect(housePrice(show("A", "2026-12-31"), rules)).toBeNull();
    expect(housePrice(show("A", "2027-01-03", { price_type: "ticketed" }), rules)).toBeNull();
    const both = ["Never a cover.", "Cover is $10."];
    expect(housePrice(show("A"), houseRules(both, both.join("\n")))).toBeNull();
  });
  it("takes \"free unless otherwise listed\", but not for a show that sells tickets", () => {
    // As on Pete's Candy Store's calendar.
    const line = "All shows are free and 21+ to attend (unless otherwise listed)";
    expect(housePrice(show("A"), houseRules([line], line))).toMatchObject({ price_type: "free", price_confidence: "medium" });
    const text = "Mallaigh Ashton\nTue Dec 29\ntickets (https://www.eventbrite.com/e/1)\nJack Adams\nMon Dec 28\nFork Soup\ntickets (https://dice.fm/x)";
    const shows = [show("Mallaigh Ashton"), show("Jack Adams"), show("Fork Soup")];
    expect([...soldElsewhere(shows, [{ url: "https://p.com/calendar", text }])]).toEqual(["2027-01-02|mallaigh ashton", "2027-01-02|fork soup"]);
  });
  it("needs the words to be on the page", () => {
    expect(houseRules(["Never a cover"], "Cover is $10")).toEqual([]);
  });
  it("doesn't take one show's price for every show's", () => {
    for (const line of ["$15 cover", "Fri Jan 8 $15"]) expect(houseRules([line], line), line).toEqual([]);
    expect(houseRules(["$35 per person + 2 drink minimum, Sunday thru Thursday."], "$35 per person + 2 drink minimum, Sunday thru Thursday.")).toHaveLength(1);
  });
  it("handles mandatory minimum-only venue rules without replacing admission", () => {
    const line = "All shows require one drink minimum";
    const rules = houseRules(explicitHouseMinimumLines(line), line);
    const priced = show("A", "2027-01-02", { price_type: "ticketed", price_amount: 20 });
    expect(houseMinimum(priced, rules)).toEqual({ minimum_spend_required: true, minimum_spend_amount: null });
    expect(housePrice(priced, rules)).toBeNull();
  });
  it("scopes a show-page minimum to the show and retains verified admission", () => {
    const event = show("Alpha Band", "2027-01-02", { price_type: "ticketed", price_amount: 15, price_confidence: "high" });
    const text = "Alpha Band\nSat Jan 2\nOne drink minimum\nBeta Band\nSat Jan 2\n$20 food/drink minimum";
    const result = priceFromShowPage({ event, text, otherNames: ["Beta Band"] }, "One drink minimum");
    expect(result).toMatchObject({ price_type: "ticketed", price_amount: 15, minimum_spend_required: true, minimum_spend_amount: null });
    const noMinimum = "Alpha Band\nSat Jan 2\nBeta Band\nSat Jan 2\n$20 food/drink minimum";
    expect(priceFromShowPage({ event, text: noMinimum, otherNames: ["Beta Band"] }, "$20 food/drink minimum")).toBeNull();
  });
  it("reads weekdays", () => {
    expect([...weekdaysIn("Fri-Sun")!]).toEqual([5, 6, 0]);
    expect([...weekdaysIn("Tuesdays and Thurs")!]).toEqual([2, 4]);
    expect(weekdaysIn("Never a cover")).toBeNull();
  });
});

describe("how sure a price is", () => {
  const raw = (event_name: string, price_text: string) => ({
    event_name, date: "2027-01-02", event_type: "live_band", is_music_event: true, price_text, genre_text: null,
  });
  it("is sure only when the price can't be another show's", () => {
    const page = "Alpha Band Jan 2 $10\nBeta Band Jan 2\nGamma Band Jan 2 $20";
    const out = cleanEvents([raw("Alpha Band", "$10"), raw("Beta Band", "$20"), raw("Gamma Band", "$20")], TODAY, page);
    expect(out.map((e) => e.price_confidence)).toEqual(["high", "medium", "high"]);
  });
  it("is never sure of a free New Year's Eve", () => {
    const [nye] = cleanEvents([{ ...raw("NYE 2027", "Free"), date: "2026-12-31" }], TODAY, "NYE 2027 Dec 31 Free");
    expect(nye).toMatchObject({ price_type: "free", price_confidence: "medium" });
  });
  it("finds a date however it is written", () => {
    for (const t of ["Sat Jan 2", "January 2nd, 2027", "2 Jan", "1/2/27", "2027-01-02"]) expect(namesDate(t, "2027-01-02"), t).toBe(true);
    for (const t of ["Jan 21", "Feb 2", "11/2", "1/25"]) expect(namesDate(t, "2027-01-02"), t).toBe(false);
  });
});

describe("saved prices", () => {
  const NOW = new Date("2026-12-31T12:00:00Z");
  const saved = (price_checked_at: string) => ({ price_type: "ticketed" as const, price_amount: 12, price_confidence: "high" as const, price_checked_at });
  it("keeps one for a few days, unless the listing now states its own", () => {
    expect(withSavedPrice(show("A"), saved("2026-12-29T00:00:00Z"), NOW).price_amount).toBe(12);
    expect(withSavedPrice(show("A"), saved("2026-12-24T00:00:00Z"), NOW)).toMatchObject({ price_amount: null, price_checked_at: null });
    const listed = show("A", TODAY, { price_type: "free", price_confidence: "high" });
    expect(withSavedPrice(listed, saved("2026-12-29T00:00:00Z"), NOW)).toBe(listed);
  });
  it("looks again for one found before the rules were corrected", () => {
    const found = saved("2026-12-27T13:00:00Z");
    expect(withSavedPrice(show("A"), found, new Date("2026-12-27T15:00:00Z")).price_amount).toBeNull();
  });
});

describe("findPrices", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads the shows' own pages, and never a page robots.txt rules out", async () => {
    forgetRobots();
    const html = (body: string) => new Response(`<html><body>${body}</body></html>`, { headers: { "content-type": "text/html" } });
    const fetched = vi.fn(async (url: string) => {
      if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nDisallow: /tm-event/two");
      if (url.includes("the-schwegs")) return html("<h1>The Schwegs</h1><p>Sat Jan 2</p><p>$12 Advance, $15 Day of Show</p>");
      return html("Nothing about money");
    });
    vi.stubGlobal("fetch", fetched);
    const create = vi.fn(async (_body: { messages: { content: string }[] }) => ({
      choices: [{ message: { tool_calls: [{ type: "function", function: { name: "report_prices", arguments: JSON.stringify({
        // The second is made up: that page was never read.
        shows: [{ show: 1, price_text: "$12 Advance, $15 Day of Show" }, { show: 2, price_text: "$9" }], house: [],
      }) } }] } }],
    }));
    const openai = { chat: { completions: { create } } } as unknown as OpenAI;
    const out = await findPrices(openai, [show("The Schwegs"), show("Two Headed Girl")], [LOUNGE], Date.now() + 5000, NOW);
    expect(out).toMatchObject([
      { event_name: "The Schwegs", price_amount: 12, price_confidence: "high", price_checked_at: NOW.toISOString() },
      { event_name: "Two Headed Girl", price_amount: null, price_confidence: null },
    ]);
    expect(create.mock.calls[0][0].messages[1].content).toContain("$12 Advance");
    expect(fetched.mock.calls.some(([u]) => /two-headed|ticketmaster/.test(u))).toBe(false);
  });
});
