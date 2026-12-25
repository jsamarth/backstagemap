import { describe, expect, it } from "vitest";
import { buildHomePage, buildTopicPage, buildVenuePage } from "../../api/_lib/pages";
import type { SeoEvent, SeoVenue } from "../../api/_lib/seo";
import { TOPICS, findTopic, liveTopics, neighborhoodLabel, tonightNyc, topicEvents, weekend } from "../../api/_lib/topics";

const TONIGHT = "2026-12-25"; // a Friday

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
  it("keeps tonight going until 4 AM in New York", () => {
    expect(tonightNyc(new Date("2026-12-26T08:59:00Z"))).toBe("2026-12-25");
    expect(tonightNyc(new Date("2026-12-26T09:00:00Z"))).toBe("2026-12-26");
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
    const page = buildTopicPage(brooklyn, [show("Sample Quartet", cellar), later], TONIGHT);
    expect(text(page.body)).toContain(
      "BackstageMap lists 1 show in Brooklyn tonight, Friday, December 25, and 1 more over the following two weeks.",
    );
    expect(text(page.body)).toContain("On tonight: Sample Quartet at Test Cellar (8 PM).");
    expect(page.body, "times stay on one line").toContain("(8&nbsp;PM)");
    expect(page.canonical).toBe("https://www.backstagemap.com/live-music/brooklyn");
    expect(page.noindex, "too few shows for search results").toBe(true);
  });

  it("points to the next show when there is none tonight", () => {
    const page = buildTopicPage(brooklyn, [show("Later", loft, { date: "2026-12-28" })], TONIGHT);
    expect(text(page.body)).toContain("no shows listed in Brooklyn tonight, Friday, December 25.");
    expect(text(page.body)).toContain("Next, on Monday, December 28: Later at Test Loft (8 PM).");
  });

  it("escapes listing text and never calls a show free", () => {
    const page = buildTopicPage(brooklyn, [show("<script>x</script>", cellar, { price_type: "free" })], TONIGHT);
    expect(page.body).not.toContain("<script>");
    expect(page.body).not.toMatch(/>Free</);
  });
});

describe("buildVenuePage", () => {
  it("describes the venue from its listings and links to it on the map", () => {
    const page = buildVenuePage({ venue: cellar, upcoming: [show("Sample Quartet", cellar)], past: [], city: [], tonight: TONIGHT });
    expect(page.title).toBe("Test Cellar: upcoming live music in East Williamsburg | BackstageMap");
    expect(text(page.body)).toContain("lists 1 upcoming show at Test Cellar. Tonight: Sample Quartet at 8 PM.");
    expect(page.body).toContain("East Williamsburg, Brooklyn");
    expect(page.body).toContain('href="/venue/v-Test Cellar/test-cellar?map=1"');
    expect((page.jsonLd as Record<string, unknown>)["@type"]).toBe("MusicVenue");
  });

  it("offers nearby shows when the venue has none", () => {
    const near = venue("Next Door", "williamsburg");
    const page = buildVenuePage({ venue: cellar, upcoming: [], past: [], city: [show("Neighbor", near)], tonight: TONIGHT });
    expect(page.body).toContain("no upcoming shows listed at Test Cellar right now");
    expect(page.body).toContain("Neighbor");
    expect((page.jsonLd as Record<string, unknown>).event).toBeUndefined();
  });
});

describe("buildHomePage", () => {
  it("lists tonight's shows with links", () => {
    const quartet = show("Sample Quartet", cellar);
    const page = buildHomePage([quartet, show("Later", loft, { date: "2026-12-28" })], TONIGHT);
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
