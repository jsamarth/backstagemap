import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dailyCap, FirecrawlBudgetError, reserveFirecrawlCall } from "../../api/_lib/firecrawlBudget";
import { getPageText } from "../../api/_lib/pipeline";

/** A scrape_logs table that only knows how many Firecrawl calls were logged. */
function fakeDb(used: number, countError: unknown = null) {
  const db = { used };
  const count = { eq: () => count, gte: async () => ({ count: countError ? null : db.used, error: countError }) };
  const client = {
    from: () => ({
      select: () => count,
      insert: async () => {
        db.used++;
        return { error: null };
      },
    }),
  } as unknown as SupabaseClient;
  return { db, client };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Firecrawl allowance", () => {
  it("defaults to 30 and accepts 0, ignoring values that aren't whole numbers", () => {
    expect(dailyCap()).toBe(30);
    vi.stubEnv("FIRECRAWL_DAILY_CAP", "0");
    expect(dailyCap()).toBe(0);
    vi.stubEnv("FIRECRAWL_DAILY_CAP", "lots");
    expect(dailyCap()).toBe(30);
  });

  it("stops at the cap even when calls arrive together", async () => {
    const { db, client } = fakeDb(28);
    const got = await Promise.all(Array.from({ length: 5 }, () => reserveFirecrawlCall(client)));
    expect(got.filter(Boolean)).toHaveLength(2);
    expect(db.used).toBe(30);
  });

  it("keeps two thirds of the allowance for venues likely to have shows", async () => {
    const { client } = fakeDb(10);
    expect(await reserveFirecrawlCall(client, false)).toBe(false);
    expect(await reserveFirecrawlCall(client, true)).toBe(true);
    expect(await reserveFirecrawlCall(fakeDb(9).client, false)).toBe(true);
  });

  it("doesn't spend when the count can't be read", async () => {
    expect(await reserveFirecrawlCall(fakeDb(0, new Error("down")).client)).toBe(false);
  });
});

describe("getPageText", () => {
  const html = (body: string) =>
    new Response(`<html><body>${body}</body></html>`, { headers: { "content-type": "text/html" } });

  it("doesn't call Firecrawl once the allowance is spent", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "key");
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) => html("Loading"));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getPageText(fakeDb(30).client, "https://venue.test")).rejects.toBeInstanceOf(FirecrawlBudgetError);
    // The site was asked for its robots.txt and the page; Firecrawl was not called.
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual(["https://venue.test/robots.txt", "https://venue.test"]);
  });

  it("still reads ordinary pages without touching the allowance", async () => {
    vi.stubEnv("FIRECRAWL_API_KEY", "key");
    vi.stubGlobal("fetch", vi.fn(async () => html("Live music tonight. ".repeat(100))));
    const { db, client } = fakeDb(30);
    expect((await getPageText(client, "https://venue.test")).provider).toBe("fetch");
    expect(db.used).toBe(30);
  });
});
