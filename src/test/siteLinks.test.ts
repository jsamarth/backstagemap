import { describe, expect, it } from "vitest";
import { filtersInWords, NO_FILTERS } from "@/lib/shows";
import { readSiteLink } from "@/lib/siteLinks";

describe("readSiteLink", () => {
  it("reads filters and a night, whatever else is in the address", () => {
    expect(readSiteLink("?styles=jam,jazz&prices=free&areas=williamsburg&night=2027-01-05&utm_medium=cpc&utm_term=open%20mic")).toEqual({
      filters: { styles: ["jazz", "jam"], prices: ["free"], areas: ["Williamsburg"] },
      night: "2027-01-05",
    });
    expect(readSiteLink("?night=tonight&styles=jam")).toEqual({ filters: { ...NO_FILTERS, styles: ["jam"] }, night: null });
  });
  it("ignores what it doesn't know", () => {
    expect(readSiteLink("?utm_medium=cpc&map=1")).toBeNull();
    expect(readSiteLink("?styles=polka&prices=cheap&areas=Atlantis&night=soon")).toBeNull();
  });
});

describe("filtersInWords", () => {
  it("names what is shown, or what is hidden when most styles are on", () => {
    expect(filtersInWords(NO_FILTERS)).toBe("");
    expect(filtersInWords({ styles: ["jam"], prices: ["free"], areas: ["Bushwick"] })).toBe("Showing: Open mics and jams, Free, Bushwick.");
    expect(filtersInWords({ styles: ["jam", "jazz", "metal", "pop", "roots", "world", "indie", "hiphop", "live"], prices: [], areas: [] })).toBe("Hiding: Electronic / dance, Classical.");
  });
});
