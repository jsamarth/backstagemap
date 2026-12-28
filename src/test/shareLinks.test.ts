import { describe, expect, it } from "vitest";
import { idsForCode, shareCode } from "@api/_lib/shareLinks";

describe("short links", () => {
  it("lead back to the show they were made from", () => {
    for (const id of ["4ae95999-ab08-4af1-b1a4-7c09983575db", "00000000-0000-4000-8000-0000000000e1", "ffffffff-ffff-4fff-bfff-ffffffffffff"]) {
      const code = shareCode(id);
      expect(code).toMatch(/^[0-9a-z]{8}$/);
      const { from, to } = idsForCode(code.toUpperCase())!;
      expect(from <= id && id <= to).toBe(true);
      expect(from.slice(0, 11)).toBe(id.slice(0, 11));
      expect(to.slice(0, 11)).toBe(id.slice(0, 11));
    }
  });

  it("turn down anything that isn't a code", () => {
    for (const code of ["", "abc", "zzzzzzzz", "k3j9x2ab1", "k3j9-2ab"]) expect(idsForCode(code)).toBeNull();
  });
});
