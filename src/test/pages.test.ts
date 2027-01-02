import { describe, expect, it } from "vitest";
import { buildHomePage, buildTopicPage } from "../../api/_lib/pages";
import { buildVenuePage } from "../../api/_lib/venuePage";
import type { SeoEvent, SeoVenue } from "../../api/_lib/seo";
import { addDays } from "../../api/_lib/scrapeRules";
import { tonightNyc } from "../../api/_lib/nights";
import { TOPICS, findTopic, liveTopics, neighborhoodLabel, topicEvents, weekend } from "../../api/_lib/topics";

const TONIGHT = "2026-12-25"; // a Friday
const NOW = new Date("2026-12-25T22:00:00Z"); // 5 PM in New York

let nextId = 0;
const venue = (name: string, neighborhood: string | null, address = "1 Test St, New York, NY"): SeoVenue => ({
  id: `v-${name}`,
  name,
  address,
  neighborhood,
  latitude: 40.7,
  longitude: -73.9,
  website_url: "https://www.example.com/shows",
});
const show = (event_name: string, venues: SeoVenue, more: Partial<SeoEvent> = {}): SeoEvent => ({
  id: `e-${nextId++}`,
  event_name,
  artist_name: null,
  date: TONIGHT,
  time_start: "20:00:00",
  time_end: null,
  event_type: "live_band",
  price_type: "ticketed",
  price_amount: null,
  source_url: null,
  venues,
  ...more,
});

const cellar = venue("Test Cellar", "east_williamsburg");
const loft = venue("Test Loft", "bushwick_(west)");
const club = venue("Smalls Jazz Club", "west_village");
/** A page's text with ordinary spaces. */
const text = (html: string) => html.replace(/&nbsp;/g, " ");
const names = (events: SeoEvent[]) => events.map((e) => e.event_name);

describe("tonight and the weekend", () => {
  it("keeps tonight going until 3 AM in New York", () => {
    expect(tonightNyc(new Date("2026-12-26T07:59:00Z"))).toBe("2026-12-25");
    expect(tonightNyc(new Date("2026-12-26T08:00:00Z"))).toBe("2026-12-26");
  });

  it("runs Friday to Sunday, from today once it has started", () => {
    expect(weekend("2026-12-23")).toEqual({ start: "2026-12-25", end: "2026-12-27" });
    expect(weekend("2026-12-26")).toEqual({ start: "2026-12-26", end: "2026-12-27" });
    expect(weekend("2026-12-27")).toEqual({ start: "2026-12-27", end: "2026-12-27" });
  });
});

describe("topics", () => {
  it("sorts shows into the right places", () => {
    const nameless = venue("No Area", null, "5 Test St, Brooklyn, NY 11211");
    const events = [show("A", cellar), show("B", loft), show("C", club), show("D", nameless)];
    expect(names(topicEvents(findTopic("live-music", "brooklyn")!, events, TONIGHT))).toEqual(["A", "B", "D"]);
    expect(names(topicEvents(findTopic("live-music", "williamsburg")!, events, TONIGHT))).toEqual(["A"]);
    expect(names(topicEvents(findTopic("jazz", "west-village")!, events, TONIGHT))).toEqual(["C"]);
  });

  it("only calls something an open mic or a jam when its name does", () => {
    const events = [
      show("Songwriters Open Mic", cellar, { event_type: "open_mic" }),
      show("Piano Karaoke", cellar, { event_type: "open_mic" }),
      show("Jam Session", cellar, { event_type: "jam_session" }),
      show("Live Music w/ Ivan", cellar, { event_type: "jam_session" }),
      show("A Tribute to Pearl Jam", cellar),
    ];
    expect(names(topicEvents(findTopic("open-mics", "nyc")!, events, TONIGHT))).toEqual(["Songwriters Open Mic"]);
    expect(names(topicEvents(findTopic("jam-sessions", "nyc")!, events, TONIGHT))).toEqual(["Jam Session"]);
  });

  it("has no free pages while free is a guess, and no made-up places", () => {
    expect(TOPICS.some((t) => t.path.startsWith("/free"))).toBe(false);
    expect(findTopic("live-music", "atlantis")).toBeUndefined();
  });

  it("only offers pages with enough shows at more than one venue", () => {
    const one = Array.from({ length: 6 }, (_, i) => show(`S${i}`, cellar));
    expect(liveTopics(one, TONIGHT)).toEqual([]);
    const paths = liveTopics([...one, show("S6", loft)], TONIGHT).map((t) => t.topic.path);
    expect(paths).toContain("/live-music/brooklyn");
    expect(paths).not.toContain("/live-music/williamsburg");
  });
});

describe("buildTopicPage", () => {
  const brooklyn = findTopic("live-music", "brooklyn")!;

  it("answers the search in its first sentence", () => {
    const later = show("Later", loft, { date: "2026-12-28" });
    const page = buildTopicPage(brooklyn, [show("Sample Quartet", cellar), later], TONIGHT, NOW);
    expect(text(page.body)).toContain(
      "BackstageMap lists 1 show in Brooklyn tonight, Friday, December 25, and 1 more over the following two weeks.",
    );
    expect(text(page.body)).toContain("On tonight: Sample Quartet at Test Cellar (8 PM).");
    expect(page.body, "times stay on one line").toContain("(8&nbsp;PM)");
    expect(page.canonical).toBe("https://www.backstagemap.com/live-music/brooklyn");
    expect(page.noindex, "too few shows for search results").toBe(true);
  });

  it("points to the next show when there is none tonight", () => {
    const page = buildTopicPage(brooklyn, [show("Later", loft, { date: "2026-12-28" })], TONIGHT, NOW);
    expect(text(page.body)).toContain("no upcoming shows listed in Brooklyn tonight, Friday, December 25.");
    expect(text(page.body)).toContain("Next, on Monday, December 28: Later at Test Loft (8 PM).");
  });

  it("leaves out shows that are over, without dropping out of search results", () => {
    const at = (hour: string, name: string, v = cellar) => show(name, v, { time_start: `${hour}:00:00` });
    const events = [at("00", "Midnight"), at("10", "Brunch"), at("12", "Noon"), at("15", "Matinee"), at("20", "Evening", loft)];
    const page = buildTopicPage(brooklyn, events, TONIGHT, NOW);
    for (const over of ["Midnight", "Brunch", "Noon"]) expect(page.body).not.toContain(over);
    expect(text(page.body)).toContain("lists 2 shows in Brooklyn tonight");
    expect(JSON.stringify(page.jsonLd)).not.toContain("Brunch");
    expect(page.noindex).toBe(false);
  });

  it("gives a venue with many shows in a day one row that holds them all", () => {
    const slots = [17, 18, 19, 20].map((h) => show(`Slot ${h}`, cellar, { time_start: `${h}:00:00` }));
    const { body } = buildTopicPage(brooklyn, [...slots, show("Other", loft)], TONIGHT, NOW);
    expect(body.match(/<details>/g)).toHaveLength(1);
    expect(body).toContain("See all 4 shows");
    for (const s of slots) expect(body.split(`/event/${s.id}/`)).toHaveLength(2);
    expect(buildTopicPage(brooklyn, slots.slice(1), TONIGHT, NOW).body).not.toContain("<details>");
  });

  it("escapes listing text and never calls a show free", () => {
    const page = buildTopicPage(brooklyn, [show("<script>x</script>", cellar, { price_type: "free" })], TONIGHT, NOW);
    expect(page.body).not.toContain("<script>");
    expect(page.body).not.toMatch(/>Free</);
  });
});

describe("buildVenuePage", () => {
  it("names a show that repeats once, with a link to each other date", () => {
    const weekly = ["2026-12-25", "2027-01-01", "2027-01-08"].map((date) => show("Friday Jam", cellar, { date, recurring_id: "r1" }));
    const { body } = buildVenuePage({ venue: cellar, upcoming: [...weekly, show("One Off", cellar)], past: [], city: [], tonight: TONIGHT, now: NOW });
    // The next show, above the list, has a link of its own.
    const list = body.slice(body.indexOf("See these shows as a list"));
    expect(list.match(/>Friday Jam</g)).toHaveLength(1);
    expect(body).toContain("Every Friday, listed until January 8");
    for (const e of weekly) expect(body).toContain(`/event/${e.id}/friday-jam`);
    expect(text(body)).toContain("lists 2 upcoming shows");
  });

  it("describes the venue from its listings and links to it on the map", () => {
    const page = buildVenuePage({ venue: cellar, upcoming: [show("Sample Quartet", cellar)], past: [], city: [], tonight: TONIGHT, now: NOW });
    expect(page.title).toBe("Test Cellar: upcoming live music in East Williamsburg | BackstageMap");
    expect(text(page.body)).toContain("lists 1 upcoming show at Test Cellar. Tonight: Sample Quartet at 8 PM.");
    expect(page.body).toContain("East Williamsburg, Brooklyn");
    expect(page.body).toContain('href="/venue/v-Test Cellar/test-cellar?map=1"');
    expect((page.jsonLd as Record<string, unknown>)["@type"]).toBe("MusicVenue");
  });

  it("moves tonight's finished shows to the recent ones", () => {
    const upcoming = [show("Brunch Set", cellar, { time_start: "11:00:00" }), show("Evening Set", cellar)];
    const { body } = buildVenuePage({ venue: cellar, upcoming, past: [], city: [], tonight: TONIGHT, now: NOW });
    expect(text(body)).toContain("lists 1 upcoming show at Test Cellar. Tonight: Evening Set");
    expect(body.indexOf("Brunch Set")).toBeGreaterThan(body.indexOf("Recent shows"));
  });

  it("puts the next show that hasn't started first, and says what is already on", () => {
    const upcoming = [show("Happy Hour Trio", cellar, { time_start: "16:00:00" }), show("Late Set", cellar, { time_start: "21:00:00" })];
    const { body } = buildVenuePage({ venue: cellar, upcoming, past: [], city: [], tonight: TONIGHT, now: NOW });
    const top = text(body.slice(0, body.indexOf("Where it is")));
    expect(top).toContain(">9 PM<");
    expect(top).toMatch(/Already on, since 4 PM: <a [^>]+>Happy Hour Trio/);
  });

  it("says when no time is listed, and marks only free shows as free", () => {
    const top = (e: SeoEvent) => {
      const { body } = buildVenuePage({ venue: cellar, upcoming: [e], past: [], city: [], tonight: TONIGHT, now: NOW });
      return body.slice(0, body.indexOf("Where it is"));
    };
    const untimed = top(show("Mystery Band", cellar, { time_start: null, price_type: "free" }));
    expect(untimed).toContain("The venue doesn't list a time");
    expect(untimed).toContain(">Free<");
    expect(top(show("Paid Band", cellar))).not.toContain(">Free<");
  });

  it("names a minimum spend, which is not a ticket and not free", () => {
    const top = (more: Partial<SeoEvent>) =>
      text(buildVenuePage({ venue: cellar, upcoming: [show("Supper Jazz", cellar, { ...more, minimum_spend_required: true, minimum_spend_amount: 35 })], past: [], city: [], tonight: TONIGHT, now: NOW }).body);
    expect(top({})).toContain("$35 minimum");
    expect(top({})).not.toContain("Check venue for price");
    expect(top({ price_type: "free" })).toContain("Free entry · $35 minimum");
  });

  it("joins a show that plays every night into one bar of the week", () => {
    const nightly = Array.from({ length: 10 }, (_, i) => show("Live jazz", cellar, { date: addDays(TONIGHT, i), recurring_id: "r2" }));
    const { body } = buildVenuePage({ venue: cellar, upcoming: nightly, past: [], city: [], tonight: TONIGHT, now: NOW });
    expect(body).toContain("grid-column:1/8");
    expect(body).toContain("Live jazz, every day this week");
  });

  it("lists tonight's shows within a walk, and none that are far", () => {
    const next = { ...venue("Next Door", "williamsburg"), latitude: 40.705 };
    const far = { ...venue("Far Away", "williamsburg"), latitude: 40.75 };
    const { body } = buildVenuePage({ venue: cellar, upcoming: [show("Ours", cellar)], past: [], city: [show("Theirs", next), show("Distant", far)], tonight: TONIGHT, now: NOW });
    const walk = body.slice(body.indexOf("Tonight, on foot from here"));
    expect(walk).toContain("0.3 mi");
    expect(walk).toContain(">Theirs<");
    expect(body).not.toContain("Distant");
  });

  it("offers nearby shows when the venue has none", () => {
    const near = venue("Next Door", "williamsburg");
    const page = buildVenuePage({ venue: cellar, upcoming: [], past: [], city: [show("Neighbor", near)], tonight: TONIGHT, now: NOW });
    expect(page.body).toContain("no upcoming shows listed at Test Cellar right now");
    expect(page.body).toContain("Neighbor");
    expect((page.jsonLd as Record<string, unknown>).event).toBeUndefined();
  });
});

describe("buildHomePage", () => {
  it("lists tonight's shows with links", () => {
    const quartet = show("Sample Quartet", cellar);
    const page = buildHomePage([quartet, show("Later", loft, { date: "2026-12-28" })], TONIGHT, NOW);
    expect(page.body).toContain("<h1");
    expect(page.body).toContain(`/event/${quartet.id}/sample-quartet`);
    expect(page.body).not.toContain("Later");
  });
});

describe("neighborhoodLabel", () => {
  it("turns keys into names", () => {
    expect(neighborhoodLabel("hells_kitchen")).toBe("Hell's Kitchen");
    expect(neighborhoodLabel("bedford_stuyvesant_(east)")).toBe("Bed-Stuy");
    expect(neighborhoodLabel("some_new_place")).toBe("Some New Place");
  });
});
