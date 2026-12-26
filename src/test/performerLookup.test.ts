import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupPerformer } from "../../api/_lib/performers";
import { performerLinks, type Performer } from "@/hooks/usePerformers";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const value = (v: unknown) => [{ mainsnak: { datavalue: { value: v } } }];

const singer = {
  id: "Q1",
  labels: { en: { value: "Andrew Choi" } },
  descriptions: { en: { value: "South Korean singer and songwriter" } },
  claims: { P31: value({ id: "Q5" }), P434: value("mb-1"), P1902: value("abc123") },
  sitelinks: { enwiki: { title: "Andrew Choi" } },
};

/** Wikidata knows only the singer; MusicBrainz knows acts with these ids by the name, or is down. */
function stub(musicBrainzIds: string[] | "down") {
  const hosts: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      hosts.push(url.hostname);
      if (url.hostname === "musicbrainz.org") {
        if (musicBrainzIds === "down") return json({}, 500);
        return json({ artists: musicBrainzIds.map((id) => ({ id, name: "Andrew Choi", score: 100, type: "Person" })) });
      }
      return url.searchParams.get("action") === "wbgetentities" ? json({ entities: { Q1: singer } }) : json({ search: [{ id: "Q1" }] });
    }),
  );
  return hosts;
}

describe("performer lookups", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("links a person when both sources mean the same act, and never asks Spotify", async () => {
    vi.stubEnv("SPOTIFY_CLIENT_ID", "id");
    vi.stubEnv("SPOTIFY_CLIENT_SECRET", "secret");
    const hosts = stub(["mb-1"]);
    const l = await lookupPerformer("Andrew Choi");
    expect(l.kind).toBe("musician");
    expect(l.spotify_url).toBe("https://open.spotify.com/artist/abc123");
    expect(l.spotify_id).toBe("abc123");
    expect(hosts.filter((h) => h.endsWith("spotify.com"))).toEqual([]);
  });

  it.each([
    ["several acts share the name", ["mb-1", "mb-2"]],
    ["the other source means someone else", ["mb-2"]],
    ["the other source knows nobody", []],
  ])("links nobody when %s", async (_, ids) => {
    stub(ids);
    const l = await lookupPerformer("Andrew Choi");
    expect(l.inconclusive).toBe(false);
    expect(l.kind).toBe("unknown");
    expect(l.spotify_url).toBeNull();
    expect(l.wikipedia_url).toBeNull();
  });

  it("trusts no match, and says so, when MusicBrainz is down", async () => {
    stub("down");
    const l = await lookupPerformer("Andrew Choi");
    expect(l.inconclusive).toBe(true);
    expect(l.kind).toBe("unknown");
  });

  it("still links an American when MusicBrainz is down", async () => {
    singer.descriptions.en.value = "American singer";
    stub("down");
    const l = await lookupPerformer("Andrew Choi");
    expect(l.inconclusive).toBe(false);
    expect(l.kind).toBe("musician");
  });
});

describe("performerLinks", () => {
  const performer = (links: Partial<Performer>) => ({ name: "Ana & Co", ...links }) as Performer;

  it("searches Spotify by name when the act's page isn't known", () => {
    expect(performerLinks(performer({}))).toEqual([{ label: "Search Spotify", url: "https://open.spotify.com/search/Ana%20%26%20Co" }]);
  });

  it("uses the act's own page when it is known", () => {
    expect(performerLinks(performer({ spotify_url: "https://open.spotify.com/artist/x" })).map((l) => l.label)).toEqual(["Spotify"]);
  });
});
