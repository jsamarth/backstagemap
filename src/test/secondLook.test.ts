import type { SupabaseClient } from "@supabase/supabase-js";
import type OpenAI from "openai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FirecrawlBudgetError } from "../../api/_lib/firecrawlBudget";
import { rereadWithBrowser } from "../../api/_lib/pipeline";

const HOME = "https://racketnyc.com/";
const CALENDAR = "https://racketnyc.com/calendar";
const racket = { name: "Racket NYC", website_url: HOME };
const show = { event_name: "The Cords", date: "2026-12-30", event_type: "live_band", price_type: "ticketed", is_music_event: true };

const db = (used: number) => {
  const count = { eq: () => count, gte: async () => ({ count: used, error: null }) };
  return { from: () => ({ select: () => count, insert: async () => ({ error: null }) }) } as unknown as SupabaseClient;
};
const openai = {
  chat: {
    completions: {
      create: async () => ({
        choices: [{ message: { tool_calls: [{ type: "function", function: { name: "extract_events", arguments: JSON.stringify({ events: [show] }) } }] } }],
      }),
    },
  },
} as unknown as OpenAI;

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.stubEnv("FIRECRAWL_API_KEY", "key");
  fetchMock = vi.fn(async () => Response.json({ success: true, data: { markdown: "Dec 30 The Cords" } }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("rereadWithBrowser", () => {
  it("finds shows on a music venue's calendar page", async () => {
    const got = await rereadWithBrowser(db(0), openai, racket, [CALENDAR], new Set([HOME, CALENDAR]), "2026-12-24");
    expect(got?.source).toBe(CALENDAR);
    expect(got?.events.map((e) => e.event_name)).toEqual(["The Cords"]);
  });

  it("spends nothing on bars or on pages Firecrawl already read", async () => {
    const bar = { name: "Some Cocktail Bar", website_url: HOME };
    expect(await rereadWithBrowser(db(0), openai, bar, [], new Set([HOME]), "2026-12-24")).toBeNull();
    expect(await rereadWithBrowser(db(0), openai, racket, [CALENDAR], new Set([HOME]), "2026-12-24")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a spent allowance so the venue isn't marked empty", async () => {
    await expect(
      rereadWithBrowser(db(30), openai, racket, [CALENDAR], new Set([CALENDAR]), "2026-12-24"),
    ).rejects.toBeInstanceOf(FirecrawlBudgetError);
  });
});
