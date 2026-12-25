import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPageText } from "../../api/_lib/pipeline";
import { RobotsBlockedError, forgetRobots, isPathAllowed, rulesFor } from "../../api/_lib/robots";

const allowed = (robots: string, path: string) => isPathAllowed(rulesFor(robots), path);

describe("robots.txt rules", () => {
  it("allows everything without rules, or with an empty disallow", () => {
    expect(allowed("", "/calendar")).toBe(true);
    expect(allowed("User-agent: *\nDisallow:", "/calendar")).toBe(true);
  });

  it("lets the longest rule win, and allow win a tie", () => {
    const robots = "User-agent: *\nDisallow: /events\nAllow: /events/calendar\nDisallow: /shop\nAllow: /shop";
    expect(allowed(robots, "/events/private")).toBe(false);
    expect(allowed(robots, "/events/calendar")).toBe(true);
    expect(allowed(robots, "/shop")).toBe(true);
  });

  it("understands wildcards, end marks, comments and query strings", () => {
    const robots = "User-agent: * # everyone\nDisallow: /*?view=\nDisallow: /*.ics$";
    expect(allowed(robots, "/calendar?view=month")).toBe(false);
    expect(allowed(robots, "/calendar")).toBe(true);
    expect(allowed(robots, "/show.ics")).toBe(false);
    expect(allowed(robots, "/show.ics.html")).toBe(true);
  });

  it("uses the group that names the scraper instead of the general one", () => {
    const named = "User-agent: *\nDisallow: /\n\nUser-agent: BackstageMapBot\nDisallow: /private";
    expect(allowed(named, "/calendar")).toBe(true);
    expect(allowed(named, "/private")).toBe(false);
    expect(allowed("User-agent: BackstageMapBot\nDisallow: /\n\nUser-agent: *\nAllow: /", "/")).toBe(false);
  });

  it("applies a group shared by several robots, and ignores groups for others", () => {
    expect(allowed("User-agent: GPTBot\nUser-agent: *\nDisallow: /", "/")).toBe(false);
    expect(allowed("User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin", "/")).toBe(true);
  });
});

describe("reading a page", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    forgetRobots();
    vi.stubEnv("FIRECRAWL_API_KEY", "key");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("neither fetches a blocked page nor spends a Firecrawl call on it", async () => {
    fetchMock = vi.fn(async () => new Response("User-agent: *\nDisallow: /", { headers: { "content-type": "text/plain" } }));
    vi.stubGlobal("fetch", fetchMock);
    const from = vi.fn();
    await expect(getPageText({ from } as unknown as SupabaseClient, "https://venue.example/")).rejects.toBeInstanceOf(RobotsBlockedError);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["https://venue.example/robots.txt"]);
    expect(from).not.toHaveBeenCalled();
  });

  it("reads the page when there is no robots.txt", async () => {
    const page = `<html><body>${"<p>Live jazz tonight at eight</p><p>Doors at seven</p>".repeat(60)}</body></html>`;
    fetchMock = vi.fn(async (url: string) =>
      url.endsWith("/robots.txt")
        ? new Response("Not found", { status: 404 })
        : new Response(page, { headers: { "content-type": "text/html" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    expect((await getPageText({} as SupabaseClient, "https://venue.example/")).provider).toBe("fetch");
  });
});
