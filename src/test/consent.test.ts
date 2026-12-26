import { expect, it } from "vitest";
import { ruleFor } from "@/lib/consent";

it("starts Google Analytics without a yes only where that was decided", () => {
  expect(["US", "PR"].map(ruleFor)).toEqual(["always", "always"]);
  expect(["CA", "IN", "BR"].map(ruleFor)).toEqual(["opt-out", "opt-out", "opt-out"]);
  expect(["DE", "GB", "CH", "NO"].map(ruleFor)).toEqual(["opt-in", "opt-in", "opt-in", "opt-in"]);
});

it("treats a country it can't tell like Europe", () => {
  for (const unknown of ["", "XX", "T1", "us", "<!doctype html>"]) expect(ruleFor(unknown), unknown).toBe("opt-in");
});
