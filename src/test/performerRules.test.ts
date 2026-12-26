import { describe, expect, it } from "vitest";
import {
  combine,
  describesMusician,
  describesNonMusician,
  hideDecision,
  isNameInText,
  isUsableName,
  linksFromMusicBrainz,
  pickMusicBrainz,
  pickWikidata,
  withoutWrongMatches,
  type WdEntity,
} from "../../api/_lib/performerRules";

const wd = (id: string, label: string, description: string, claims: Record<string, unknown[]> = {}, enwiki?: string): WdEntity => ({
  id,
  labels: { en: { value: label } },
  descriptions: { en: { value: description } },
  claims: Object.fromEntries(
    Object.entries(claims).map(([p, vals]) => [p, vals.map((v) => ({ mainsnak: { datavalue: { value: v } } }))]),
  ),
  sitelinks: enwiki ? { enwiki: { title: enwiki } } : {},
});
const human = { P31: [{ id: "Q5" }] };

describe("known wrong matches", () => {
  it("drops the Korean singer Andrew Choi but keeps another act with that name", () => {
    const korean = wd("Q15229870", "Andrew Choi", "South Korean singer and songwriter", human);
    expect(pickWikidata("Andrew Choi", withoutWrongMatches([korean]))).toBeNull();
    const local = wd("Q1", "Andrew Choi", "American singer", human);
    expect(pickWikidata("Andrew Choi", withoutWrongMatches([korean, local]))?.id).toBe("Q1");
  });
});

describe("names", () => {
  it("drops placeholders and keeps real names", () => {
    expect(isUsableName("Special Guests")).toBe(false);
    expect(isUsableName("TBA")).toBe(false);
    expect(isUsableName("Camila Meza")).toBe(true);
  });

  it("only accepts names copied from the listing", () => {
    const text = "Joshua Roman, Cello, Camila Meza, Vocals and Guitar | Carnegie Hall";
    expect(isNameInText("Camila Meza", text)).toBe(true);
    expect(isNameInText("Yo-Yo Ma", text)).toBe(false);
    expect(isNameInText("Roman", "Romantic piano night")).toBe(false);
  });
});

describe("descriptions", () => {
  it("tells musicians from comedians", () => {
    expect(describesMusician("American jazz cellist")).toBe(true);
    expect(describesNonMusician("American stand-up comedian")).toBe(true);
    expect(describesNonMusician("American comedian and musician")).toBe(false);
    expect(describesNonMusician("American singer-songwriter")).toBe(false);
  });
});

describe("pickWikidata", () => {
  it("finds the musician among same-name items", () => {
    const items = [
      wd("Q1", "Sandcastle", "structure made of sand"),
      wd("Q2", "Sandcastle", "Brooklyn indie rock band", { P1902: ["abc123"] }, "Sandcastle (band)"),
    ];
    const pick = pickWikidata("Sandcastle", items);
    expect(pick?.id).toBe("Q2");
    expect(pick?.links.spotify_url).toBe("https://open.spotify.com/artist/abc123");
    expect(pick?.links.wikipedia_url).toBe("https://en.wikipedia.org/wiki/Sandcastle_(band)");
  });

  it("reports a lone comedian as not a musician", () => {
    const pick = pickWikidata("Jeff Arcuri", [wd("Q9", "Jeff Arcuri", "American stand-up comedian", human)]);
    expect(pick?.nonMusic).toBe(true);
    expect(pick?.music).toBe(false);
  });

  it("does not count a comedian's album IDs as music", () => {
    const pick = pickWikidata("Jerry Seinfeld", [
      wd("Q10", "Jerry Seinfeld", "American comedian and actor", { ...human, P434: ["mb-1"], P1902: ["sp-1"] }),
    ]);
    expect(pick?.music).toBe(false);
    expect(pick?.nonMusic).toBe(true);
  });

  it("refuses to guess between two musicians with the same name", () => {
    const items = [
      wd("Q3", "John Smith", "English folk singer", human),
      wd("Q4", "John Smith", "Australian jazz guitarist", human),
    ];
    expect(pickWikidata("John Smith", items)).toBeNull();
  });

  it("needs an American match when other sources know several acts by the name", () => {
    const singer = [wd("Q7", "Andrew Choi", "South Korean singer and songwriter", human)];
    expect(pickWikidata("Andrew Choi", singer, { shared: true })).toBeNull();
    const local = [wd("Q8", "Joe Martin", "American bassist", human)];
    expect(pickWikidata("Joe Martin", local, { shared: true })?.id).toBe("Q8");
  });

  it("needs more than a name to match a person from elsewhere", () => {
    const singer = [wd("Q7", "Andrew Choi", "South Korean singer and songwriter", { ...human, P434: ["mb-7"] })];
    expect(pickWikidata("Andrew Choi", singer)).toBeNull();
    expect(pickWikidata("Andrew Choi", singer, { onlyMbId: "another" })).toBeNull();
    expect(pickWikidata("Andrew Choi", singer, { onlyMbId: "mb-7" })?.id).toBe("Q7");
    const band = [wd("Q18", "Khruangbin Two", "British rock band", { P434: ["mb-8"] })];
    expect(pickWikidata("Khruangbin Two", band)?.id).toBe("Q18");
  });

  it("ignores the dead, albums, offices and one-word nicknames", () => {
    const music = { P434: ["mb"] };
    expect(pickWikidata("Ray Barretto", [wd("Q11", "Ray Barretto", "American percussionist (1929\u20132006)", human)])).toBeNull();
    expect(pickWikidata("Elvis", [wd("Q12", "Elvis", "American singer", { ...human, P570: ["1977"] })])).toBeNull();
    expect(pickWikidata("Shake", [wd("Q13", "Shake", "album by Siegel\u2013Schwall Band", music)])).toBeNull();
    expect(pickWikidata("DOS", [wd("Q14", "DOS", "executive department of the U.S. federal government", music)])).toBeNull();
    const aliased = wd("Q15", "System of a Down", "Armenian-American heavy metal band", music);
    aliased.aliases = { en: [{ value: "SOAD" }] };
    expect(pickWikidata("SOAD", [aliased])).toBeNull();
    // Still going: a birth year or a founding year alone isn't a life span.
    expect(pickWikidata("Gary Bartz", [wd("Q16", "Gary Bartz", "American jazz saxophonist (born 1940)", human)])?.id).toBe("Q16");
    expect(pickWikidata("Mosaic", [wd("Q17", "Mosaic", "American vocal band (2002-)")])?.id).toBe("Q17");
  });

  it("does not call a common name a comedian when several people share it", () => {
    const items = [wd("Q5", "Chris Brown", "American comedian", human), wd("Q6", "Chris Brown", "British politician", human)];
    expect(pickWikidata("Chris Brown", items)).toBeNull();
  });
});

describe("MusicBrainz", () => {
  it("prefers the US act when names collide", () => {
    const pick = pickMusicBrainz("Lotus", [
      { id: "a", name: "Lotus", score: 100, country: "GB" },
      { id: "b", name: "Lotus", score: 100, country: "US", disambiguation: "jam band" },
    ]);
    expect(pick?.id).toBe("b");
  });

  it("needs a person to be from the US", () => {
    expect(pickMusicBrainz("Ana Silva", [{ id: "d", name: "Ana Silva", score: 100, type: "Person", country: "PT" }])).toBeNull();
    expect(pickMusicBrainz("Ana Silva", [{ id: "e", name: "Ana Silva", score: 100, type: "Person", country: "US" }])?.id).toBe("e");
    expect(pickMusicBrainz("Fado Trio", [{ id: "f", name: "Fado Trio", score: 100, type: "Group", country: "PT" }])?.id).toBe("f");
  });

  it("flags comedy from tags", () => {
    const pick = pickMusicBrainz("Jeff Arcuri", [{ id: "c", name: "Jeff Arcuri", score: 100, tags: [{ name: "stand-up comedy" }] }]);
    expect(pick?.comedy).toBe(true);
  });

  it("reads links from URL relationships", () => {
    const links = linksFromMusicBrainz([
      { type: "free streaming", url: { resource: "https://open.spotify.com/artist/XYZ" } },
      { type: "bandcamp", url: { resource: "https://lotus.bandcamp.com/" } },
      { type: "wikidata", url: { resource: "https://www.wikidata.org/wiki/Q42" } },
      { type: "official homepage", url: { resource: "https://lotusvibes.com/" } },
    ]);
    expect(links.spotify_url).toBe("https://open.spotify.com/artist/XYZ");
    expect(links.bandcamp_url).toBe("https://lotus.bandcamp.com/");
    expect(links.wikidataId).toBe("Q42");
    expect(links.website_url).toBe("https://lotusvibes.com/");
  });
});

describe("combine", () => {
  it("keeps a comedian with an album as not a musician and drops their links", () => {
    const r = combine({
      wd: pickWikidata("Jeff Arcuri", [wd("Q9", "Jeff Arcuri", "American stand-up comedian", human)]),
      mb: null,
      mbLinks: null,
    });
    expect(r.kind).toBe("not_musician");
    expect(r.spotify_url).toBeNull();
  });

  it("leaves unknown acts unknown", () => {
    expect(combine({ wd: null, mb: null, mbLinks: null }).kind).toBe("unknown");
  });
});

describe("hideDecision", () => {
  const comedian = { name: "Jeff Arcuri", kind: "not_musician" as const, evidence: "Wikidata: American stand-up comedian" };

  it("hides a comedian's show when the model agrees", () => {
    const reason = hideDecision({ category: "comedy", modelReason: "stand-up comedy", eventText: "Jeff Arcuri", performers: [comedian] });
    expect(reason).toMatch(/stand-up comedy/);
  });

  it("keeps the show when the model alone thinks it isn't music", () => {
    expect(
      hideDecision({ category: "theater", modelReason: "theater", eventText: "Letterkenny Live", performers: [] }),
    ).toBeNull();
  });

  it("keeps a mixed bill with a confirmed musician", () => {
    expect(
      hideDecision({
        category: "comedy",
        modelReason: "comedy",
        eventText: "Comedy and music night",
        performers: [comedian, { name: "Lotus", kind: "musician", evidence: "MusicBrainz" }],
      }),
    ).toBeNull();
  });

  it("hides when the model is unsure but every performer is a confirmed comedian", () => {
    expect(hideDecision({ category: "unsure", modelReason: null, eventText: "Jeff Arcuri", performers: [comedian] })).toMatch(/Jeff Arcuri/);
  });

  it("hides a bare comedian listing even when the model guesses music", () => {
    expect(hideDecision({ category: "music", modelReason: null, eventText: "Jeff Arcuri", performers: [comedian] })).toMatch(/Jeff Arcuri/);
  });

  it("keeps a comedian's show when the listing mentions music", () => {
    expect(
      hideDecision({ category: "music", modelReason: null, eventText: "Jeff Arcuri with a live band", performers: [comedian] }),
    ).toBeNull();
  });

  it("keeps an unsure show when only some performers are confirmed comedians", () => {
    expect(
      hideDecision({
        category: "unsure",
        modelReason: null,
        eventText: "Jeff Arcuri and Ripe",
        performers: [comedian, { name: "Ripe", kind: "unknown", evidence: null }],
      }),
    ).toBeNull();
  });

  it("uses the listing text as evidence", () => {
    expect(
      hideDecision({ category: "comedy", modelReason: "stand-up comedy", eventText: "Brooklyn Comedy Night", performers: [] }),
    ).not.toBeNull();
  });
});

import { isTrustedGithubClaims } from "../../api/_lib/scheduleAuth";

describe("isTrustedGithubClaims", () => {
  const good = {
    repository: "jsamarth/backstagemap",
    ref: "refs/heads/main",
    workflow_ref: "jsamarth/backstagemap/.github/workflows/scheduler.yml@refs/heads/main",
    event_name: "schedule",
  };

  it("accepts the scheduler workflow on main", () => {
    expect(isTrustedGithubClaims(good)).toBe(true);
    expect(isTrustedGithubClaims({ ...good, event_name: "workflow_dispatch" })).toBe(true);
  });

  it("rejects forks, other branches, other workflows and pull requests", () => {
    expect(isTrustedGithubClaims({ ...good, repository: "someone/backstagemap" })).toBe(false);
    expect(isTrustedGithubClaims({ ...good, ref: "refs/heads/feature" })).toBe(false);
    expect(isTrustedGithubClaims({ ...good, workflow_ref: "jsamarth/backstagemap/.github/workflows/other.yml@refs/heads/main" })).toBe(false);
    expect(isTrustedGithubClaims({ ...good, event_name: "pull_request" })).toBe(false);
  });
});
