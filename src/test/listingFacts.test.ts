import { describe, expect, it } from "vitest";
import { eventTypeFrom, genresIn, isNamedAct, isNotAShow, priceFromQuote, quotable, quoteOnPage } from "../../api/_lib/listingFacts";
import { fallbackGenres } from "../../api/_lib/musicVenues";
import { extractJsonLdEvents } from "../../api/_lib/scrapeRules";

const price = (quote: string | null, said = {}) => {
  const p = priceFromQuote(quote === null ? null : quotable(quote), said);
  return [p.price_type, p.price_amount];
};

describe("prices", () => {
  it("reads free entry", () => {
    for (const q of ["FREE", "Never a cover, no cover ever", "No Cover", "Free with RSVP", "No cover, $20 minimum", "All shows are free ($10 suggested donation)"]) {
      expect(price(q), q).toEqual(["free", null]);
    }
  });
  it("doesn't take other kinds of free for free entry", () => {
    for (const q of ["Feel free to dance", "Free parking", "Free before 11pm", "Smoke-free venue", null, "8 PM", "price: 0", "Free happy hour drink", "spirit-free cocktails"]) {
      expect(price(q), String(q)).toEqual([null, null]);
    }
  });
  it("reads amounts, lowest first unless the model named another one on the page", () => {
    expect(price("$15 adv / $20 door")).toEqual(["cover", 15]);
    expect(price("$15 adv / $20 at the bar", { amount: 20 })).toEqual(["ticketed", 20]);
    expect(price("Tickets $33.85", { amount: 30 })).toEqual(["ticketed", 33.85]);
    expect(price("Free before 11, $10 after", { type: "free" })).toEqual(["ticketed", 10]);
    expect(price("price: 25 to price: 40")).toEqual(["ticketed", 25]);
    expect(price("$20.87 ($15.00 Face value + $5.87 Fees)")).toEqual(["ticketed", 20.87]);
    expect(price("Entry is $35 per person plus a two drink minimum")).toEqual(["ticketed", 35]);
    expect(price("$20 per person minimum")).toEqual([null, null]);
    expect(price("$29.99-$2,249.99")).toEqual(["ticketed", 29.99]);
  });
  it("doesn't take a menu's price for the show's", () => {
    expect(price("There is a mandatory $25 fixed price menu for people under 21")).toEqual([null, null]);
    expect(price("$75 three-course prix fixe menu")).toEqual([null, null]);
    expect(price("$25 cover, menu available")).toEqual(["cover", 25]);
  });
  it("doesn't take an amount alone when the page says it is a menu or a part of the price", () => {
    const page = quotable("General Admission $20.87 ($15.00 Face value + $5.87 Fees). Mandatory $25 fixed price menu. Late show $30");
    for (const q of ["$15.00", "$25"]) expect(quoteOnPage(q, page), q).toBeNull();
    for (const q of ["$20.87", "$30"]) expect(quoteOnPage(q, page), q).toBe(q);
  });
  it("keeps cover and tickets without an amount", () => {
    expect(price("Cover charge")).toEqual(["cover", null]);
    expect(price("Buy Tickets")).toEqual(["ticketed", null]);
  });
  it("only accepts words that are on the page", () => {
    const page = quotable("Doors 7PM \n  “No   Cover”");
    expect(quoteOnPage('"no cover"', page)).toBe('"no cover"');
    expect(quoteOnPage("$10", page)).toBeNull();
    expect(quoteOnPage("", page)).toBeNull();
  });
  it("reads offers in structured data", () => {
    const ld = (offers: unknown) =>
      extractJsonLdEvents(
        `<script type="application/ld+json">${JSON.stringify({ "@type": "MusicEvent", name: "A", startDate: "2026-12-30", offers })}</script>`,
      )[0];
    expect(ld({ price: "20.00" })).toContain("price: 20");
    expect(ld({ "@type": "AggregateOffer", lowPrice: 15, highPrice: 30, url: "https://x.y" })).toContain("price: 15 to price: 30");
    expect(ld([{ price: 10 }, { price: 25 }])).toContain("price: 10 to price: 25");
    expect(ld({ url: "https://x.y" })).not.toContain("price");
  });
});

describe("genres", () => {
  it("finds genres named in the listing", () => {
    expect(genresIn("Edsel Gomez Latin Jazz Trio")).toEqual(["jazz", "latin"]);
    expect(genresIn("Apache Brown - Blues / Funk")).toEqual(["blues", "rnb_soul"]);
    expect(genresIn("Holiday pop-up", null)).toEqual([]);
    expect(genresIn("Brooklyn black metal and hardcore")).toEqual(["metal"]);
    expect(genresIn("New York String Orchestra")).toEqual(["classical"]);
    expect(genresIn("indie pop")).toEqual(["pop"]);
    expect(genresIn("indie, post-punk")).toEqual(["rock"]);
    expect(genresIn("hardcore techno")).toEqual(["electronic"]);
    expect(genresIn("Mercury Lounge House Band")).toEqual([]);
  });
  it("gives up when a listing names everything", () => {
    expect(genresIn("rock, pop, country, hip hop and disco")).toEqual([]);
  });
  it("falls back to who plays, then to the venue", () => {
    expect(fallbackGenres("Dizzy's Club", ["American blues guitarist"])).toEqual(["blues"]);
    expect(fallbackGenres("Dizzy's Club")).toEqual(["jazz"]);
    expect(fallbackGenres("Winnie's Jazz Club")).toEqual(["jazz"]);
    expect(fallbackGenres("Elsewhere")).toEqual([]);
  });
});

describe("open mics and jams", () => {
  it("corrects the type from the name", () => {
    expect(eventTypeFrom("live_band", "Songwriters Open Mic")).toBe("open_mic");
    expect(eventTypeFrom("live_band", "Monthly Jazz Jam presented by Ridgewood Jazz")).toBe("jam_session");
    expect(eventTypeFrom("live_band", "Sunday Night Traditional Irish Seisiún")).toBe("jam_session");
    expect(eventTypeFrom("open_mic", "Open Decks w/ Steen")).toBe("dj");
    expect(eventTypeFrom("open_mic", "Piano Karaoke with Ben Easton", "Like an open mic")).toBe("live_band");
    expect(eventTypeFrom("jam_session", "Aeterna Fuse")).toBe("live_band");
    expect(eventTypeFrom("jam_session", "Listening session: Anita O'Day")).toBe("live_band");
    expect(eventTypeFrom("jam_session", "A Tribute to Pearl Jam")).toBe("live_band");
    expect(eventTypeFrom("jam_session", "Live Music w/ Ivan", "Bring your horn, open jam all night")).toBe("jam_session");
    expect(eventTypeFrom("live_band", "SonAhead: The Birthday Jam")).toBe("live_band");
  });
});

describe("prices of rooms", () => {
  it("aren't the price of a show", () => {
    for (const words of ["$36/hr", "$36 / hour plus tax", "$9 per person per hour", "One flat fee from $3,150", "$700 per event"])
      expect(priceFromQuote(words, { type: "ticketed" }).price_amount, words).toBeNull();
    expect(priceFromQuote("$275 per person", {}).price_amount).toBe(275);
    expect(priceFromQuote("$20, 1 hour open bar", {}).price_amount).toBe(20);
    expect(priceFromQuote("$25 General, $900 table", { amount: 900 }).price_amount).toBe(25);
  });
});

describe("packages", () => {
  it("aren't shows", () => {
    for (const name of ["1 Hour Kids Package", "2 Hour Kids Package", "Muses Silver Package"]) expect(isNotAShow(name), name).toBe(true);
    for (const name of ["Package", "The Package Tour", "Package Deal with DJ Sam"]) expect(isNotAShow(name), name).toBe(false);
  });
});

describe("names of acts", () => {
  it("knows a kind of night from someone who performs", () => {
    const nobody = ["[Karaoke]", "[PIXIE’S BIG ADVENTURE]", "Karaoke Night", "Karaoke Wednesday", "Live Music Nightly", "Live Jazz", "DJs", "Live Dj’s", "DJ Nights", "DJ Set", "DJ Dance Party", "The Jazz Jam", "DJs Spinning Vinyl Live", "DJ’s & Dancing", "Dance Party", "Open Mic", "NYC's Premier Jazz artists"];
    expect(nobody.filter(isNamedAct)).toEqual([]);
    const acts = ["DJ Premier", "DJ Vinyl", "The Band", "The Music", "DJ Ray", "DJR", "Rae The Band", "Birdland Big Band", "THE HOT TODDIES JAZZ BAND", "The Cafe Wha? House Band", "NY Night Train", "Salsa Na'Ma", "Amethyst Valentino", "Live", "The Late Show Band of Ana", "SANFORD:"];
    expect(acts.filter((a) => !isNamedAct(a))).toEqual([]);
  });
});
