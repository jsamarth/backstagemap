import { describe, expect, it, vi } from "vitest";
import { shareOrCopy } from "@/lib/share";

const data = { title: "Jazz Trio at Pete's", url: "https://www.backstagemap.com/event/1/jazz-trio" };

function fakeNav(overrides: Partial<Navigator>): Navigator {
  return { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) }, ...overrides } as unknown as Navigator;
}

describe("shareOrCopy", () => {
  it("uses the native share sheet when available", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const nav = fakeNav({ share });
    expect(await shareOrCopy(data, nav)).toBe("shared");
    expect(share).toHaveBeenCalledWith(data);
    expect(nav.clipboard.writeText).not.toHaveBeenCalled();
  });

  it("treats closing the share sheet as cancelled, not an error", async () => {
    const share = vi.fn().mockRejectedValue(Object.assign(new Error("closed"), { name: "AbortError" }));
    expect(await shareOrCopy(data, fakeNav({ share }))).toBe("cancelled");
  });

  it("copies the link when sharing is not supported or fails", async () => {
    const nav = fakeNav({});
    expect(await shareOrCopy(data, nav)).toBe("copied");
    expect(nav.clipboard.writeText).toHaveBeenCalledWith(data.url);

    const blocked = fakeNav({ share: vi.fn().mockRejectedValue(new Error("NotAllowedError")) });
    expect(await shareOrCopy(data, blocked)).toBe("copied");
  });

  it("reports failure when nothing works", async () => {
    const nav = { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } } as unknown as Navigator;
    expect(await shareOrCopy(data, nav)).toBe("failed");
  });
});
