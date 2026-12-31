import { describe, expect, it, vi } from "vitest";
import { shareOrCopy } from "@/lib/share";

const url = "https://backstagemap.com/s/43t17b8r";

function fakeNav(overrides: Partial<Navigator>): Navigator {
  return { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) }, ...overrides } as unknown as Navigator;
}

describe("shareOrCopy", () => {
  it("shares the link alone through the native share sheet when available", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const nav = fakeNav({ share });
    expect(await shareOrCopy(url, nav)).toBe("shared");
    expect(share).toHaveBeenCalledWith({ url });
    expect(nav.clipboard.writeText).not.toHaveBeenCalled();
  });

  it("treats closing the share sheet as cancelled, not an error", async () => {
    const share = vi.fn().mockRejectedValue(Object.assign(new Error("closed"), { name: "AbortError" }));
    expect(await shareOrCopy(url, fakeNav({ share }))).toBe("cancelled");
  });

  it("copies the link when sharing is not supported or fails", async () => {
    const nav = fakeNav({});
    expect(await shareOrCopy(url, nav)).toBe("copied");
    expect(nav.clipboard.writeText).toHaveBeenCalledWith(url);

    const blocked = fakeNav({ share: vi.fn().mockRejectedValue(new Error("NotAllowedError")) });
    expect(await shareOrCopy(url, blocked)).toBe("copied");
  });

  it("reports failure when nothing works", async () => {
    const nav = { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } } as unknown as Navigator;
    expect(await shareOrCopy(url, nav)).toBe("failed");
  });
});
