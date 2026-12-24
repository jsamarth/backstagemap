import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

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
});
