import { describe, expect, it } from "vitest";
import { fixtures } from "../../evals/listings-v1";
import { replay } from "../../evals/replay";
import { minimumSpend, priceFromQuote, isActuallyFree } from "../../api/_lib/listingFacts";
import { resolveSubUrls } from "../../api/_lib/scrapeRules";
import { withShowFields, SHOW_FIELDS } from "../../api/_lib/showFields";

describe("source-backed regression fixtures", () => {
  for (const fixture of fixtures) it(fixture.id, () => {
    const result = replay(fixture);
    expect(result.falsePositives).toEqual([]);
    expect(result.falseNegatives).toEqual([]);
    expect(result.fieldErrors).toEqual([]);
  });
  it("filters private dining pages", () => {
    expect(resolveSubUrls([fixtures[1].url], "https://fandimata.com/")).toEqual([]);
  });
  it("separates mandatory spend from suggestions", () => {
    expect(minimumSpend("$35 food and drink minimum")).toEqual({minimum_spend_required:true, minimum_spend_amount:35});
    expect(minimumSpend("one drink minimum")).toEqual({minimum_spend_required:true, minimum_spend_amount:null});
    expect(isActuallyFree(priceFromQuote("free, $10 suggested donation", {}))).toBe(true);
    expect(isActuallyFree(priceFromQuote("free before 11 rsvp", {}))).toBe(false);
    expect(priceFromQuote("$35 food/drink minimum", {}).price_amount).toBeNull();
    expect(minimumSpend("Free entry, no two drink minimum")).toEqual({minimum_spend_required:false, minimum_spend_amount:null});
    expect(isActuallyFree(priceFromQuote("No cover, no $20 minimum", {}))).toBe(true);
    expect(minimumSpend("No cover and $20 minimum")).toEqual({minimum_spend_required:true, minimum_spend_amount:20});
    expect(priceFromQuote("$15 donation required", {}).price_amount).toBe(15);
    expect(priceFromQuote("$10 suggested donation", {}).price_amount).toBeNull();
  });
  it("supports schema-rollout read fallback, without swallowing other failures", async () => {
    const fields: string[] = [];
    await expect(withShowFields(async (s) => {
      fields.push(s);
      if (s.includes("minimum_spend")) throw { code: "42703", message: "column minimum_spend_required does not exist" };
      return 42;
    })).resolves.toBe(42);
    expect(fields[0]).toBe(SHOW_FIELDS);
    expect(fields[1]).not.toContain("minimum_spend");
    await expect(withShowFields(async () => { throw {code:"42703",message:"unrelated column"}; })).rejects.toMatchObject({code:"42703"});
  });
});
