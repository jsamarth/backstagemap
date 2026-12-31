import type OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pageAbout, showKey, type ExtractedEvent } from "../../api/_lib/scrapeRules";
import { actSites } from "../../api/_lib/showPrices";
import { aboutAct, aboutShow, actsFrom, around, genreBacklog, genreFor, holds, judgeGenres, stands, venueWords, type Act, type Listing } from "../../api/_lib/genres";
import { processVenue } from "../../api/_lib/pipeline";
import { genresOfLabels, genresOfPerformers } from "../../api/_lib/performers";

const listing = (event_name: string, more: Partial<Listing> = {}): Listing => ({ event_name, event_type: "live_band", ...more });

type Answer = { genre: string; clue: string; words: string | null };
/** A model that answers each listing by name, and skips those it has no answer for. */
function model(answers: Record<string, Answer>, asked: string[] = []) {
  const create = async ({ messages }: { messages: { content: string }[] }) => {
    asked.push(messages[1].content);
    const listings = [...messages[1].content.matchAll(/^(\d+)\. (.*)$/gm)].flatMap(([, number, name]) =>
      answers[name] ? [{ number: Number(number), ...answers[name] }] : [],
    );
    return { choices: [{ message: { tool_calls: [{ type: "function", function: { arguments: JSON.stringify({ listings }) } }] } }] };
  };
  return { chat: { completions: { create } } } as unknown as OpenAI;
}

describe("karaoke and singer-songwriters", () => {
  const act = (name: string, description: string, ...genres: Act["genres"]): Act => ({ name, note: `${description}; genres: ${genres.join(", ").replace(/_/g, " ")}`, genres });
  const brady = act("Dylan Brady", "American music producer and singer-songwriter", "electronic", "pop");

  it("gives karaoke a genre only when its name has one, without asking the model", async () => {
    const asked: string[] = [];
    const names = ["Karaoke", "ka-RAY-oke", "Punk Rock Karaoke", "BUCKIN' KARAOKE NY"];
    const answers = await judgeGenres(model({ Karaoke: { genre: "rock", clue: "venue", words: "Rock House" } }, asked), "The Rock House", names.map((n) => listing(n)));
    expect(names.map((n) => genreFor(listing(n), answers))).toEqual([[], [], ["rock"], ["folk_country"]]);
    expect(asked).toEqual([]);
  });

  it("doesn't take an act's job for a genre", async () => {
    const judge = async (acts: Act[]) => {
      const l = listing(`${acts[0].name}, Nick León`, { acts });
      return genreFor(l, await judgeGenres(model({ [l.event_name]: { genre: "folk_country", clue: "known_act", words: acts[0].name } }), "Elsewhere", [l]));
    };
    expect(await judge([brady])).toEqual(["electronic"]);
    expect(await judge([act("Jack Kays", "American singer-songwriter")])).toEqual([]);
    expect(await judge([act("Jess Williamson", "American singer-songwriter", "folk_country")])).toEqual(["folk_country"]);
    expect(await judge([act("Mariel Buckley", "Canadian country music singer-songwriter")])).toEqual(["folk_country"]);
  });

  it("refuses only the saved genres that came from those", () => {
    expect(stands(listing("ka-RAY-oke"), ["electronic"], [])).toBe(false);
    expect(stands(listing("BUCKIN' KARAOKE NY"), ["folk_country"], [])).toBe(true);
    expect(stands(listing("Dylan Brady"), ["folk_country"], [brady])).toBe(false);
    expect(stands(listing("Dylan Brady"), ["electronic"], [brady])).toBe(true);
    expect(stands(listing("Hank Doe"), ["folk_country"], [])).toBe(true);
    expect(stands(listing("Jess Williamson"), ["folk_country"], [act("Jess Williamson", "American singer-songwriter", "folk_country")])).toBe(true);
  });
});

describe("evidence", () => {
  it("takes a listing's words up to the next show, not a neighbour's", () => {
    const page = "Jan 2\nGrave Tenants\nDoom from Queens (https://x.example/a)\nJan 3\nMina Vale\nSynth-pop";
    expect(around("Grave Tenants", page, ["Grave Tenants", "Mina Vale"])).toBe("| Doom from Queens | Jan 3 |");
    expect(around("Nobody", page, [])).toBe("");
  });

  it("reads a show's own page from its heading, below the menu", () => {
    expect(aboutShow("Mina Vale", "Mina Vale | The Club\nHome\nJazz brunch\nMina Vale\nDark synth-pop")).toBe("Mina Vale | Dark synth-pop");
  });

  it("finds how a venue describes its music, and leaves out its listings", () => {
    const page = "Menu\nA dive bar and home for heavy metal in Brooklyn.\nJazz night in the back room, 8 PM\nWe have a pool table in the bar.";
    expect(venueWords(page)).toBe("A dive bar and home for heavy metal in Brooklyn.");
  });

  it("lists confirmed musicians with what the sources say", () => {
    const act = (name: string, kind: string, description: string | null, evidence: string) => ({ name, kind, description, evidence });
    expect(
      actsFrom([
        act("A", "musician", "American band", "Wikidata; genres: metal, rock"),
        act("B", "musician", null, "MusicBrainz; genres: none"),
        act("C", "unknown", null, ""),
        null,
      ]),
    ).toEqual([{ name: "A", note: "American band; genres: metal, rock", genres: ["metal", "rock"] }]);
  });

  it("accepts only words that are there and that say something about the music", () => {
    const l = listing("Baby Killer", { artist_name: "Baby Killer", onCalendar: "blistering d-beat from Queens", acts: [{ name: "Militia", note: "band", genres: [] }] });
    expect(holds(l, "listing", "Blistering d-beat", "")).toBe(true);
    expect(holds(listing("Los Primos", { description: "Psychedelic guitars and Colombian cumbia" }), "listing", "psychedelic, cumbia", "")).toBe(true);
    expect(holds(l, "listing", "black metal", "")).toBe(false);
    expect(holds(l, "listing", "Baby Killer", "")).toBe(false);
    expect(holds(l, "known_act", "Militia", "")).toBe(true);
    expect(holds(l, "known_act", "Baby Killer", "")).toBe(false);
    expect(holds(l, "venue", "heavy metal bar", "The Pit | A heavy metal bar")).toBe(true);
    expect(holds(l, "venue", "jazz club", "The Pit")).toBe(false);
    expect(holds(l, "none", null, "")).toBe(false);
    expect(holds(listing("Emo Nite", { event_type: "dj" }), "listing", "Emo Nite", "")).toBe(true);
    expect(holds(listing("I Love Rockstars", { event_type: "dj" }), "listing", "Rockstars", "")).toBe(false);
    expect(holds(listing("Live Music", { artist_name: "Al Trio" }), "listing", "Al Trio live music", "")).toBe(false);
  });
});

describe("the genre step", () => {
  it("gives one genre with evidence, none without, and asks again about skipped shows", async () => {
    const asked: string[] = [];
    const shows = [listing("Grave Tenants", { onCalendar: "doom and sludge" }), listing("Blue Spruce"), listing("Mina Vale")];
    const got = await judgeGenres(
      model({ "Grave Tenants": { genre: "metal", clue: "listing", words: "doom and sludge" }, "Blue Spruce": { genre: "rock", clue: "listing", words: "Blue Spruce" } }, asked),
      "The Pit",
      shows,
    );
    expect(genreFor(shows[0], got)).toEqual(["metal"]);
    expect(genreFor(shows[1], got)).toEqual([]);
    expect(genreFor(shows[2], got)).toBeUndefined();
    expect(asked).toHaveLength(2);
    expect(asked[1]).not.toContain("Grave Tenants");
  });

  it("falls back to a genre in the name, then to a room that books only one", async () => {
    const unclear = { genre: "unclear", clue: "none", words: null };
    const shows = [listing("Sunday Blues Brunch"), listing("Ada Quill")];
    const answers = model({ "Sunday Blues Brunch": unclear, "Ada Quill": unclear });
    const club = await judgeGenres(answers, "Village Vanguard", shows);
    expect(shows.map((s) => genreFor(s, club))).toEqual([["blues"], ["jazz"]]);
    const bar = await judgeGenres(answers, "TV Eye", shows);
    expect(shows.map((s) => genreFor(s, bar))).toEqual([["blues"], []]);
  });

  it("takes a trio for jazz only where jazz is common", async () => {
    const jazz = { genre: "jazz", clue: "listing", words: "bebop" };
    const shows = [listing("Ada Quill Trio"), listing("Ada Quill"), listing("Reed One", { description: "bebop" }), listing("Reed Two", { description: "bebop" })];
    const unclear = { genre: "unclear", clue: "none", words: null };
    const answers = { "Ada Quill Trio": unclear, "Ada Quill": unclear, "Reed One": jazz, "Reed Two": jazz };
    const got = await judgeGenres(model(answers), "The Den", shows);
    expect(shows.slice(0, 2).map((s) => genreFor(s, got))).toEqual([["jazz"], []]);
    const elsewhere = await judgeGenres(model(answers), "The Den", shows.slice(0, 3));
    expect(genreFor(shows[0], elsewhere)).toEqual([]);
  });

  it("goes with the headliner when acts play different genres", async () => {
    const acts = [{ name: "Militia", note: "American hip-hop group", genres: [] }, { name: "Orbital Strike", note: "Hardcore punk band", genres: [] }];
    const show = listing("Orbital Strike, Militia", { acts });
    const got = await judgeGenres(model({ [show.event_name]: { genre: "hip_hop", clue: "known_act", words: "Militia" } }), "The Pit", [show]);
    expect(genreFor(show, got)).toEqual(["metal"]);
  });

  it("falls back to what a source files the first act under", async () => {
    const acts = [{ name: "Iron Larder", note: "band", genres: ["metal" as const] }, { name: "Mina Vale", note: "singer", genres: ["pop" as const, "rock" as const] }];
    const show = listing("Mina Vale • Iron Larder", { acts });
    const got = await judgeGenres(model({ [show.event_name]: { genre: "unclear", clue: "none", words: null } }), "The Pit", [show]);
    expect(genreFor(show, got)).toEqual(["pop"]);
  });

  it("fails when the model gives no answer", async () => {
    await expect(judgeGenres(model({}), "The Pit", [listing("Blue Spruce")])).rejects.toThrow("no answer");
  });
});

describe("the catch-up run", () => {
  const event = (id: string, venue_id: string, event_name: string, genres: string[] | null) => ({
    ...listing(event_name), id, venue_id, genres, artist_name: null, description: "thrash", performers_checked_at: "2026-12-29T09:00:00Z", event_performers: [],
  });
  const tables: Record<string, unknown[]> = {
    show_details: [event("1", "v1", "Grave Tenants", ["jazz"]), event("2", "v2", "Iron Larder", null), event("3", "v2", "Settled", ["pop"]), event("4", "v3", "Quiet", [])],
    venues: ["v1", "v2", "v3"].map((id) => ({ id, name: id, extracted_at: "2026-12-28T10:00:00Z" })),
    scrape_logs: [{ venue_id: "v2", created_at: "2026-12-29T01:00:00Z" }, { venue_id: "v3", created_at: "2026-12-30T01:00:00Z" }],
  };
  const run = async (dryRun: boolean) => {
    const updates: unknown[] = [];
    const asked: string[][] = [];
    const logged: { venue_id: string }[] = [];
    const db = {
      from: (table: string) => {
        const answer = { data: tables[table], error: null };
        const keep = (test: (r: { venue_id: string; genres: string[] | null }) => boolean) => {
          answer.data = (answer.data as { venue_id: string; genres: string[] | null }[]).filter(test);
          return read;
        };
        const read: Record<string, unknown> = { range: () => Object.assign(Promise.resolve(answer), { returns: async () => answer }) };
        for (const m of ["gte", "eq", "is", "order"]) read[m] = () => read;
        read.or = () => keep((r) => !r.genres?.length);
        read.in = (column: string, ids: string[]) => {
          if (column !== "venue_id") return read;
          asked.push(ids);
          return keep((r) => ids.includes(r.venue_id));
        };
        return {
          select: () => read,
          insert: async (row: { venue_id: string }) => (logged.push(row), { error: null }),
        };
      },
      rpc: async (_: string, { p_ids, p_genres }: { p_ids: string[]; p_genres: string[] }) => (updates.push({ genres: p_genres, ids: p_ids }), { error: null }),
    } as unknown as SupabaseClient;
    const metal = { genre: "metal", clue: "listing", words: "thrash" };
    const summary = await genreBacklog(db, model({ "Grave Tenants": metal, "Iron Larder": metal }), "2026-12-28", { dryRun });
    return { summary, updates, asked, logged: logged.map((l) => l.venue_id) };
  };

  it("judges venues never judged, and shows without a genre whose acts were looked up since", async () => {
    const { summary, updates, asked, logged } = await run(false);
    expect(summary).toMatchObject({ due: 2, judged: 2, failed: 0, shows: 2, counts: { metal: 2 } });
    expect(updates).toEqual([{ genres: ["metal"], ids: ["1"] }, { genres: ["metal"], ids: ["2"] }]);
    expect(logged.sort()).toEqual(["v1", "v2"]);
    // Nothing more is read about the venue with nothing new.
    expect(asked).toEqual([["v1", "v2"]]);
  });

  it("saves nothing in a dry run", async () => {
    const { summary, updates, logged } = await run(true);
    expect(summary.lines).toHaveLength(2);
    expect([updates, logged]).toEqual([[], []]);
  });
});

describe("saved genres that can't be right", () => {
  const run = async (loggedAt: string, later = false) => {
    const shows = [
      { id: "1", event_name: "ka-RAY-oke", genres: ["electronic"], event_type: "live_band" },
      { id: "2", event_name: "Iron Larder", genres: ["rock"], event_type: "live_band" },
      { id: "3", event_name: "Karaoke", genres: [], event_type: "live_band" },
      { id: "4", event_name: "Punk Rock Karaoke", genres: later ? ["rock"] : [], event_type: "live_band" },
      { id: "5", event_name: "Jack Kays", genres: ["folk_country"], event_type: "live_band", source: "Wikidata; genres: none" },
      { id: "6", event_name: "Ruth B.", genres: ["folk_country"], event_type: "live_band", source: "Wikidata; genres: pop, rnb_soul" },
    ].map((s) => ({
      ...s, venue_id: "v1", artist_name: null, description: null, performers_checked_at: null,
      event_performers: s.source ? [{ performers: { name: s.event_name, kind: "musician", description: "American singer-songwriter", evidence: s.source } }] : [],
    }));
    const tables: Record<string, unknown[]> = {
      show_details: shows,
      venues: [{ id: "v1", name: "Ray's", extracted_at: "2026-12-29T00:00:00Z" }],
      scrape_logs: [{ venue_id: "v1", created_at: loggedAt }],
    };
    const updates: unknown[] = [];
    const db = {
      from: (table: string) => {
        const chain: Record<string, unknown> = { then: (done: (r: unknown) => unknown) => Promise.resolve({ data: tables[table], error: null }).then(done) };
        for (const m of ["select", "gte", "is", "in", "or", "order", "range", "returns"]) chain[m] = () => chain;
        chain.insert = async () => ({ error: null });
        return chain;
      },
      rpc: async (_: string, args: { p_ids: string[]; p_genres: string[] }) => (updates.push([args.p_ids, args.p_genres]), { error: null }),
    } as unknown as SupabaseClient;
    await genreBacklog(db, model({ "Ruth B.": { genre: "folk_country", clue: "known_act", words: "Ruth B." } }), "2026-12-30");
    return updates;
  };

  it("clears them once, fills in karaoke named after a genre, and leaves the other shows alone", async () => {
    expect(await run("2026-12-29T12:00:00Z")).toEqual([[["1"], []], [["4"], ["rock"]], [["6"], ["pop"]]]);
    expect(await run("2027-01-01T12:00:00Z", true)).toEqual([]);
  });
});

describe("genres of known musicians", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("turns a source's labels into ours, most named first", () => {
    expect(genresOfLabels(["shoegaze", "thrash metal", "black metal", "seen live"])).toEqual(["metal", "rock"]);
    expect(genresOfLabels(["house"])).toEqual(["electronic"]);
  });

  it("asks Wikidata first and MusicBrainz for the rest, and leaves out those it couldn't ask about", async () => {
    vi.stubGlobal("fetch", async (input: string) => {
      const url = new URL(String(input));
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
      if (url.hostname === "musicbrainz.org") return url.pathname.endsWith("mb-down") ? json({}, 500) : json({ id: "mb-2", name: "B", tags: [{ name: "hardcore", count: 2 }] });
      if (url.searchParams.get("props") === "labels") return json({ entities: { Q9: { id: "Q9", labels: { en: { value: "big beat" } } } } });
      return json({ entities: { Q1: { id: "Q1", claims: { P136: [{ mainsnak: { datavalue: { value: { id: "Q9" } } } }] } } } });
    });
    const p = (id: string, wikidata_id: string | null, musicbrainz_id: string | null) => ({ id, evidence: "", wikidata_id, musicbrainz_id });
    const got = await genresOfPerformers([p("a", "Q1", "mb-1"), p("b", null, "mb-2"), p("c", null, "mb-down")], Date.now() + 10_000);
    expect(Object.fromEntries(got)).toEqual({ a: ["electronic"], b: ["metal"] });
  });
});

describe("evidence beyond the calendar", () => {
  const pages = [{
    url: "https://bar.example/calendar",
    text: "Jack Adams (http://www.jackadams.example/)\n9:30pm\nMatt Pinto (https://www.instagram.com/mattpinto/)\nGrave Tenants\n10pm\nwebsite (https://gravetenants.example)\nQuiet One\nMap (https://maps.example/bar)",
  }];
  const event = (event_name: string) => ({ event_name, date: "2026-12-28" }) as ExtractedEvent;

  it("finds the act's own website, and no social network or other link", () => {
    const events = ["Jack Adams", "Matt Pinto", "Grave Tenants", "Quiet One"].map(event);
    const found = actSites(events, pages);
    expect(events.map((e) => found.get(showKey(e)))).toEqual(["http://www.jackadams.example/", undefined, "https://gravetenants.example", undefined]);
  });

  it("takes only the lines that name a genre, from a page about that act", () => {
    const page = "Jack Francis Adams\nTour dates\nA songwriter raised on country and bluegrass.\nShop";
    expect(aboutAct("Jack Adams", page, "")).toBe("A songwriter raised on country and bluegrass.");
    expect(aboutAct("Mina Vale", page, "")).toBe("");
    expect(aboutAct("Jack Adams", "Jack Adams\nTour dates", "")).toBe("");
  });

  it("reads how a page describes itself", () => {
    const html = `<head><meta content="Offering nightly Jazz performances &amp; dinner" name="description"></head><body>Menu</body>`;
    expect(pageAbout(html)).toBe("Offering nightly Jazz performances & dinner");
    expect(pageAbout("<head><title>Bar</title></head>")).toBe("");
    expect(venueWords("Menu", pageAbout(html))).toContain("nightly Jazz");
    expect(venueWords("Menu", "A cozy bar")).toBe("");
  });
});

describe("a scrape", () => {
  /** Scrapes a venue whose show is saved with these genres, judged before by a scrape, the catch-up or nobody. */
  async function scrape(saved: string[], judgedBy: string | null) {
    const filler = Array.from({ length: 80 }, (_, i) => `<p>Drink number ${i} on the menu</p>`).join("");
    const pages: Record<string, string> = {
      "https://bar.example/": `<html><body>${filler}<p>Dec 30</p><p><a href="/shows/blue-spruce">Blue Spruce</a></p></body></html>`,
      "https://bar.example/shows/blue-spruce": "<html><body><h1>Blue Spruce</h1><p>Doom metal from Queens, December 30</p></body></html>",
    };
    vi.stubGlobal("fetch", async (url: string) =>
      pages[url] ? new Response(pages[url], { headers: { "content-type": "text/html" } }) : new Response("", { status: 404 }),
    );
    const judge = model({ "Blue Spruce": { genre: "metal", clue: "listing", words: "Doom metal from Queens" } });
    const create = async (request: { tools: { function: { name: string } }[] }) => {
      const tool = request.tools[0].function.name;
      if (tool === "report_genres") return judge.chat.completions.create(request as never);
      const args =
        tool === "extract_events" ? { events: [{ event_name: "Blue Spruce", date: "2026-12-30", event_type: "live_band", is_music_event: true }] }
        : tool === "report_kinds" ? { listings: [{ number: 1, kind: "act", words: null }] }
        : {};
      return { choices: [{ message: { tool_calls: [{ type: "function", function: { name: tool, arguments: JSON.stringify(args) } }] } }] };
    };
    const updates: unknown[] = [];
    const logged: { workflow: string }[] = [];
    const db = {
      from: (table: string) => {
        const data = table === "show_details" || table === "events" ? [{ id: "e1", date: "2026-12-30", event_name: "Blue Spruce", hidden_reason: null, genres: saved, event_performers: [] }] : [];
        let workflow: unknown;
        const answer = () => (table === "scrape_logs" && judgedBy && workflow === judgedBy ? [{ created_at: "2026-12-29T00:00:00Z" }] : data);
        const chain: Record<string, unknown> = { then: (done: (r: unknown) => unknown) => Promise.resolve({ data: answer(), error: null }).then(done) };
        chain.eq = (column: string, value: unknown) => (column === "workflow" && (workflow = value), chain);
        for (const m of ["select", "delete", "gte", "lt", "or", "not", "is", "in", "limit", "order"]) chain[m] = () => chain;
        chain.update = () => chain;
        chain.upsert = async () => ({ error: null });
        chain.insert = async (row: { workflow: string }) => (logged.push(row), { error: null });
        return chain;
      },
      rpc: async (_: string, args: { p_genres: string[] }) => (updates.push({ genres: args.p_genres }), { error: null }),
    } as unknown as SupabaseClient;
    const venue = { id: "v1", name: "The Pit", website_url: "https://bar.example/", scrape_status: "extracted", scrape_fail_count: 0, last_scraped_at: null, extracted_at: null };
    await processVenue(db, { chat: { completions: { create } } } as unknown as OpenAI, venue, "2026-12-28");
    vi.unstubAllGlobals();
    return { updates, logged: logged.map((l) => l.workflow) };
  }

  it("opens the show's own page and saves the genre it finds there", async () => {
    expect(await scrape([], null)).toEqual({ updates: [{ genres: ["metal"] }], logged: ["vetting", "genres-scrape", "page_read"] });
  });

  it("corrects what the catch-up guessed without the page, and keeps what a scrape settled", async () => {
    expect((await scrape(["hip_hop"], "genres")).updates).toEqual([{ genres: ["metal"] }]);
    expect((await scrape(["metal"], "genres-scrape")).updates).toEqual([]);
  });
});
