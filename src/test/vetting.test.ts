import type OpenAI from "openai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { isNotAShow } from "../../api/_lib/listingFacts";
import { processVenue } from "../../api/_lib/pipeline";
import { cleanEvents } from "../../api/_lib/scrapeRules";
import { booksMusic, mergeReason, nearby, vetBacklog, vetReason, vetShows } from "../../api/_lib/vetting";

const bar = "Foolproof Whiskey Bar";
const show = (event_name: string, more = {}) => ({ event_name, event_type: "live_band", ...more });

/** A model that answers each listing by name, and skips those it has no answer for. */
function model(kinds: Record<string, string>, asked: string[] = []) {
  const create = async ({ messages }: { messages: { content: string }[] }) => {
    asked.push(messages[1].content);
    const listings = [...messages[1].content.matchAll(/^(\d+)\. (.*)$/gm)].flatMap(([, number, name]) =>
      kinds[name] ? [{ number: Number(number), words: name, kind: kinds[name] }] : [],
    );
    return { choices: [{ message: { tool_calls: [{ type: "function", function: { arguments: JSON.stringify({ listings }) } }] } }] };
  };
  return { chat: { completions: { create } } } as unknown as OpenAI;
}

describe("names that settle it", () => {
  it("spots what isn't music", () => {
    for (const name of [
      "$1 Wing Mondays",
      "Taco Tuesdays",
      "PLANT BINGO BRUNCH",
      "Duglust x Groove: Knicks Watch Parties",
      "Smash Bros. Ultimate Tournament: Holiday Party",
      "Callus Lab Spelling Bee",
      "Story Collider",
      "National Pizza Day",
      "St. Patrick's Day",
      "Valentine’s Day",
      "Swingers party",
      "Rehearsal",
    ])
      expect([name, isNotAShow(name)]).toEqual([name, true]);
  });

  it("leaves music alone", () => {
    for (const name of [
      "Karaoke Night",
      "Trivia & Karaoke",
      "Industry Mondays with DJ Ray",
      "Wing Mondays with Live Music",
      "BOOTS! VALENTINE'S À GO-GO!",
      "CenterStage Live Karaoke (St. Patrick’s Day Special)",
      "Shake , Rattle & Roll Dueling Pianos",
      "The Beers",
      "Tequila Sunrise",
      "2'step 2'sday featuring Nolan Lunsford",
    ])
      expect([name, isNotAShow(name)]).toEqual([name, false]);
  });

  it("keeps karaoke when scraping", () => {
    const raw = [{ event_name: "Karaoke Night", date: "2026-12-30", event_type: "live_band", is_music_event: true }];
    expect(cleanEvents(raw, "2026-12-28", "Karaoke Night, Wed Dec 30")).toHaveLength(1);
  });
});

describe("vetting", () => {
  it("decides from the kind of event", () => {
    expect(vetReason(show("Wednesday Specials"), "food_or_drink", "half off", false)).toBe('Vetting: food or drink ("half off")');
    expect(vetReason(show("Tired Horses"), "act", null, false)).toBeNull();
    expect(vetReason(show("Karaoke with Sam"), "karaoke", null, false)).toBeNull();
  });

  it("shows an unclear one only with a sign of music", () => {
    expect(vetReason(show("New Year's Eve"), "unclear", null, false)).toBe("Vetting: no sign of music");
    // Improv and drag, found in the check of December 30.
    expect(vetReason(show("Haus Jam"), "jam_or_open_mic", null, true)).toBe("Vetting: theater or variety");
    expect(vetReason(show("Red Lantern District"), "act", null, true)).toBe("Vetting: theater or variety");
    expect(vetReason(show("New Year's Eve", { genres: ["jazz"] }), "unclear", null, false)).toBeNull();
    expect(vetReason(show("New Year's Eve"), "unclear", null, true)).toBeNull();
  });

  it("doesn't let the model hide sure music", () => {
    expect(vetReason(show("NYE Dinner with the Sam Wilson Trio"), "food_or_drink", null, false)).toBeNull();
    expect(vetReason(show("Dana Lyn", { notes: ["American fiddler"] }), "comedy", null, false)).toBeNull();
  });

  it("trusts a holiday at a place that mostly has music", () => {
    const nye = show("New Year's Eve");
    expect(vetReason(nye, "holiday_or_party_without_music", null, true)).toBeNull();
    expect(vetReason(nye, "holiday_or_party_without_music", null, false)).toBe("Vetting: holiday or party without music");
    expect(vetReason(show("[happy hour] Gem Tunes", { event_type: "dj" }), "food_or_drink", null, true)).toBeNull();
    expect(vetReason(show("Arnez J."), "comedy", null, true)).toBe("Vetting: comedy");
    expect(booksMusic("Union Pool", [])).toBe(true);
    expect(booksMusic("TAO Downtown Nightclub", [])).toBe(true);
    expect(booksMusic(bar, ["act", "act", "unclear"])).toBe(false);
    expect(booksMusic(bar, ["act", "dj_or_dance_party", "act", "holiday_or_party_without_music"])).toBe(true);
    expect(booksMusic(bar, ["act", "food_or_drink", "unclear", "sports"])).toBe(false);
  });

  it("lets a singer who shares a name with an actress in, and a comedian not", () => {
    const match = (who: string) => ({ hidden_reason: `Not a music show. Evidence: Ava Preston (Wikidata: American ${who})` });
    expect(vetReason(show("Ava Preston", match("actress")), "unclear", null, true)).toBeNull();
    expect(vetReason(show("Ava Preston", match("comedian")), "unclear", null, true)).toBe("Vetting: no sign of music");
    expect(vetReason(show("Geoffrey Asmus"), "act", null, true)).toBe("Vetting: not a musician");
  });

  it("doesn't take back that someone is a comedian, unless the listing names music", () => {
    const hidden_reason = 'Vetting: comedy ("Arnez J.")';
    expect(vetReason(show("Arnez J.", { hidden_reason }), "act", null, true)).toBe(hidden_reason);
    expect(vetReason(show("Arnez J. Trio", { hidden_reason }), "act", null, true)).toBeNull();
    expect(vetReason(show("NYE", { hidden_reason: "Vetting: no sign of music" }), "act", null, false)).toBeNull();
  });

  it("asks once per name, with the words around it, and again about skipped ones", async () => {
    const asked: string[] = [];
    const got = await vetShows(
      model({ "Quiet Night": "act", "Oyster Hour": "food_or_drink" }, asked),
      bar,
      [show("Quiet Night"), show("Quiet Night"), show("Oyster Hour"), show("Left Out")],
      "Events\nOyster Hour   $2 oysters until 7",
    );
    expect(got.get("Quiet Night")).toBeNull();
    expect(got.get("Oyster Hour")).toContain("food or drink");
    expect(got.has("Left Out")).toBe(false);
    expect(asked).toHaveLength(2);
    expect(asked[0]).toContain("on the page: Events Oyster Hour $2 oysters until 7");
    expect(asked[1]).not.toContain("Oyster Hour");
  });

  it("fails when the model gives no answer", async () => {
    await expect(vetShows(model({}), bar, [show("Quiet Night")])).rejects.toThrow("no answer");
    expect((await vetShows(model({}), bar, [])).size).toBe(0);
  });

  it("keeps the performer check's reasons, and its own when there is no new answer", () => {
    expect(mergeReason("Not a music show: comedian", null)).toBe("Not a music show: comedian");
    expect(mergeReason("Vetting: comedy", null)).toBeNull();
    expect(mergeReason("Vetting: comedy", undefined)).toBe("Vetting: comedy");
    expect(mergeReason(null, "Vetting: comedy")).toBe("Vetting: comedy");
  });

  it("lets a musician who shares a name with an actress back in", async () => {
    const hidden_reason = "Not a music show. Evidence: Hannah Marks (Wikidata: American actress)";
    const asked: string[] = [];
    const got = await vetShows(model({ "Hannah Marks": "act" }, asked), "The Jazz Gallery", [show("Hannah Marks", { hidden_reason })]);
    expect(asked[0]).toContain("maybe another person: Hannah Marks (Wikidata: American actress)");
    expect(mergeReason(hidden_reason, got.get("Hannah Marks"))).toBeNull();
    expect(mergeReason("Not a music show: comedy. Evidence: Luenell", null)).toContain("Luenell");
  });

  it("finds the words around a name", () => {
    expect(nearby("Trio", "no such act")).toBe("");
    expect(nearby("TRIO", "Fri  \n the trio   plays")).toBe("Fri the trio plays");
  });
});

describe("the catch-up run", () => {
  const event = (id: string, venue_id: string, event_name: string, hidden_reason: string | null = null) => ({
    ...show(event_name),
    id,
    venue_id,
    hidden_reason,
    event_performers: [],
  });
  const tables: Record<string, unknown[]> = {
    show_details: [
      event("1", "v1", "$1 Wing Mondays"),
      event("2", "v1", "Quiet Night"),
      event("3", "v1", "Chess Club", "Not a music show"),
      event("4", "v2", "Already Vetted"),
      // A saved genre can be a guess, so it doesn't make a show music.
      { ...event("5", "v1", "House Special"), genres: ["jazz"] },
    ],
    venues: [
      { id: "v1", name: bar, extracted_at: "2026-12-28T10:00:00Z" },
      { id: "v2", name: "Vetted Bar", extracted_at: "2027-01-02T10:00:00+00:00" },
    ],
    scrape_logs: [
      { venue_id: "v1", created_at: "2026-12-26T10:00:00Z" },
      { venue_id: "v2", created_at: "2027-01-02T10:00:00Z" },
    ],
  };

  it("hides what isn't music at venues that weren't vetted since their last scrape", async () => {
    const updates: unknown[] = [];
    const asked: string[][] = [];
    const logged: { venue_id: string }[] = [];
    const db = {
      from: (table: string) => {
        let data = tables[table];
        const read: Record<string, unknown> = { range: () => Object.assign(Promise.resolve({ data, error: null }), { returns: () => Promise.resolve({ data, error: null }) }) };
        for (const m of ["gte", "eq", "order"]) read[m] = () => read;
        read.in = (column: string, ids: string[]) => {
          asked.push(ids);
          data = data.filter((r) => ids.includes((r as Record<string, string>)[column]));
          return read;
        };
        return {
          select: () => read,
          update: (values: object) => ({ in: async (_: string, ids: string[]) => (updates.push({ ...values, ids }), { error: null }) }),
          insert: async (row: { venue_id: string }) => (logged.push(row), { error: null }),
        };
      },
    } as unknown as SupabaseClient;
    const kinds = { "$1 Wing Mondays": "food_or_drink", "Quiet Night": "act", "Chess Club": "trivia_or_games", "House Special": "unclear" };
    const summary = await vetBacklog(db, model(kinds), "2026-12-28");
    expect(summary).toMatchObject({ due: 1, vetted: 1, failed: 0 });
    expect(updates).toEqual([
      { hidden_reason: 'Vetting: not a show ("$1 Wing Mondays")', ids: ["1"] },
      { hidden_reason: 'Vetting: no sign of music ("House Special")', ids: ["5"] },
    ]);
    expect(logged.map((l) => l.venue_id)).toEqual(["v1"]);
    // The shows of the vetted venue aren't even read.
    expect(asked).toEqual([["v1"]]);
  });
});

describe("a scrape", () => {
  it("vets shows before it saves them, and keeps the performer check's reasons", async () => {
    const page = `<html><body>${Array.from({ length: 80 }, (_, i) => `<p>Drink number ${i} on the menu</p>`).join("")}<p>Dec 30 Quiet Night</p><p>Dec 30 Oyster Hour</p><p>Dec 30 Joe Smith</p></body></html>`;
    vi.stubGlobal("fetch", async (url: string) =>
      String(url).endsWith("robots.txt") ? new Response("", { status: 404 }) : new Response(page, { headers: { "content-type": "text/html" } }),
    );
    const found = ["Quiet Night", "Oyster Hour", "Joe Smith"].map((event_name) => ({ ...show(event_name), date: "2026-12-30", is_music_event: true }));
    const vetter = model({ "Quiet Night": "act", "Oyster Hour": "food_or_drink", "Joe Smith": "act" });
    const create = async (request: { messages: { content: string }[]; tools: { function: { name: string } }[] }) => {
      const tool = request.tools[0].function.name;
      if (tool === "report_kinds") return vetter.chat.completions.create(request as never);
      const args = tool === "extract_events" ? { events: found } : {};
      return { choices: [{ message: { tool_calls: [{ type: "function", function: { name: tool, arguments: JSON.stringify(args) } }] } }] };
    };
    const saved: { event_name: string; hidden_reason: string | null }[] = [];
    const logged: unknown[] = [];
    const db = {
      from: (table: string) => {
        const data = table === "show_details" ? [{ date: "2026-12-30", event_name: "Joe Smith", hidden_reason: "Not a music show", event_performers: [] }] : [];
        const chain: Record<string, unknown> = { then: (done: (r: unknown) => unknown) => Promise.resolve({ data, error: null }).then(done) };
        for (const m of ["select", "update", "delete", "eq", "gte", "lt", "or", "not", "is", "in", "limit", "order"]) chain[m] = () => chain;
        chain.upsert = async (rows: typeof saved) => (saved.push(...rows), { error: null });
        chain.insert = async (row: unknown) => (logged.push(row), { error: null });
        return chain;
      },
    } as unknown as SupabaseClient;
    const venue = { id: "v1", name: bar, website_url: "https://bar.example/", scrape_status: "extracted", scrape_fail_count: 0, last_scraped_at: null, extracted_at: null };
    await processVenue(db, { chat: { completions: { create } } } as unknown as OpenAI, venue, "2026-12-28");
    vi.unstubAllGlobals();
    expect(Object.fromEntries(saved.map((r) => [r.event_name, r.hidden_reason]))).toEqual({
      "Quiet Night": null,
      "Oyster Hour": 'Vetting: food or drink ("Oyster Hour")',
      "Joe Smith": "Not a music show",
    });
    expect(logged).toMatchObject([{ venue_id: "v1", workflow: "vetting" }, { venue_id: "v1", workflow: "page_read" }]);
  });
});
