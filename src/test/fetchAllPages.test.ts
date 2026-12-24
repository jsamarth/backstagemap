import { describe, expect, it, vi } from "vitest";
import { fetchAllPages } from "@/lib/fetchAllPages";

const table = (n: number) =>
  vi.fn(async (from: number, to: number) => ({
    data: Array.from({ length: n }, (_, i) => i).slice(from, to + 1),
    error: null,
  }));

describe("fetchAllPages", () => {
  it("reads past the first 1,000 rows", async () => {
    const page = table(2300);
    expect(await fetchAllPages(page)).toHaveLength(2300);
    expect(page).toHaveBeenCalledTimes(3);
  });

  it("makes one request when everything fits in it", async () => {
    const page = table(960);
    expect(await fetchAllPages(page)).toHaveLength(960);
    expect(page).toHaveBeenCalledTimes(1);
  });

  it("throws when a page fails", async () => {
    await expect(fetchAllPages(async () => ({ data: null, error: new Error("down") }))).rejects.toThrow("down");
  });
});
