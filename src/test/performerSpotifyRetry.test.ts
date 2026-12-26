import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

/** Wikidata and MusicBrainz know nothing; Spotify search answers as given. */
function stubSources(spotifySearch: () => Response) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const host = new URL(String(input)).hostname;
      if (host === "accounts.spotify.com") return json({ access_token: "test", expires_in: 3600 });
      if (host === "api.spotify.com") return spotifySearch();
      if (host === "musicbrainz.org") return json({ artists: [] });
      return json({ search: [] });
    }),
  );
}

describe("Spotify lookups", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("SPOTIFY_CLIENT_ID", "id");
    vi.stubEnv("SPOTIFY_CLIENT_SECRET", "secret");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("leaves a performer unchecked when Spotify is down, so it is searched again", async () => {
    stubSources(() => json({}, 503));
    const { lookupPerformer } = await import("../../api/_lib/performers");
    const l = await lookupPerformer("Small Local Band");
    expect(l.errors.some((e) => e.startsWith("spotify:"))).toBe(true);
    expect(l.spotifyChecked).toBe(false);
  });

  it("marks a performer checked when Spotify answers with no match", async () => {
    stubSources(() => json({ artists: { items: [] } }));
    const { lookupPerformer } = await import("../../api/_lib/performers");
    const l = await lookupPerformer("Small Local Band");
    expect(l.errors).toEqual([]);
    expect(l.spotifyChecked).toBe(true);
  });

  it("stops searching once the quota is spent, until the time Spotify gives", async () => {
    const search = vi.fn(() => json({ error: { status: 429, reason: "QUOTA_EXCEEDED" } }, 429, { "Retry-After": "7200" }));
    stubSources(search);
    const { lookupPerformer } = await import("../../api/_lib/performers");
    const first = await lookupPerformer("Small Local Band");
    expect(first.errors).toEqual(["spotify: api.spotify.com 429 QUOTA_EXCEEDED, retry after 7200s"]);

    const second = await lookupPerformer("Another Local Band");
    expect(search).toHaveBeenCalledTimes(1);
    expect(second.errors).toEqual([]);
    expect(second.spotifyChecked).toBe(false);

    vi.setSystemTime(Date.now() + 7_201_000);
    search.mockImplementation(() => json({ artists: { items: [] } }));
    expect((await lookupPerformer("Another Local Band")).spotifyChecked).toBe(true);
    vi.useRealTimers();
  });

  it("waits out a short rate limit and searches again", async () => {
    const search = vi.fn(() => json({ artists: { items: [] } }));
    search.mockImplementationOnce(() => json({}, 429, { "Retry-After": "1" }));
    stubSources(search);
    const { lookupPerformer } = await import("../../api/_lib/performers");
    expect((await lookupPerformer("Small Local Band")).spotifyChecked).toBe(true);
    expect(search).toHaveBeenCalledTimes(2);
  });
});

describe("names shared by several acts", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("SPOTIFY_CLIENT_ID", "id");
    vi.stubEnv("SPOTIFY_CLIENT_SECRET", "secret");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const singer = {
    id: "Q1",
    labels: { en: { value: "Andrew Choi" } },
    descriptions: { en: { value: "South Korean singer and songwriter" } },
    claims: { P31: [{ mainsnak: { datavalue: { value: { id: "Q5" } } } }] },
    sitelinks: { enwiki: { title: "Andrew Choi" } },
  };
  /** Wikidata knows only the singer; Spotify knows this many acts by the name, or is down. */
  function stub(spotifyCount: number | "down", musicBrainzDown = false) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        if (url.hostname === "accounts.spotify.com") return json({ access_token: "test", expires_in: 3600 });
        if (url.hostname === "api.spotify.com") {
          if (spotifyCount === "down") return json({}, 500);
          return json({ artists: { items: Array.from({ length: spotifyCount }, (_, i) => ({ id: `s${i}`, name: "Andrew Choi" })) } });
        }
        if (url.hostname === "musicbrainz.org") return musicBrainzDown ? json({}, 500) : json({ artists: [] });
        return url.searchParams.get("action") === "wbgetentities" ? json({ entities: { Q1: singer } }) : json({ search: [{ id: "Q1" }] });
      }),
    );
  }

  it("links nobody when the name is shared", async () => {
    stub(3);
    const { lookupPerformer } = await import("../../api/_lib/performers");
    const l = await lookupPerformer("Andrew Choi");
    expect(l.kind).toBe("unknown");
    expect(l.wikipedia_url).toBeNull();
    expect(l.spotify_url).toBeNull();
  });

  it("links the act when the name is its own", async () => {
    stub(1);
    const { lookupPerformer } = await import("../../api/_lib/performers");
    const l = await lookupPerformer("Andrew Choi");
    expect(l.wikipedia_url).toContain("Andrew_Choi");
    expect(l.spotify_url).toContain("s0");
  });

  it("trusts no match when nothing can say whether the name is shared", async () => {
    stub("down", true);
    const { lookupPerformer } = await import("../../api/_lib/performers");
    const l = await lookupPerformer("Andrew Choi");
    expect(l.inconclusive).toBe(true);
    expect(l.kind).toBe("unknown");
  });
});
