import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sent: [string, Record<string, unknown>][] = [];

/** Opens the site on a New York day and does one thing there. */
async function visit(day: string) {
  vi.setSystemTime(new Date(`${day}T17:00:00Z`));
  const { countHumanAction } = await import("@/lib/humanVisits");
  countHumanAction("open_show");
}
const visitors = () => sent.filter(([fn]) => fn === "record_visitor").map(([, body]) => body.p_days_since_first);

describe("returning visitors", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.stubEnv("VITE_COUNTED_HOSTS", window.location.hostname);
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      sent.push([url.split("/").at(-1)!, JSON.parse(String(init.body))]);
      return Promise.resolve();
    });
    localStorage.clear();
    sent.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("counts a new visitor once, and their first return within a week once", async () => {
    await visit("2026-12-28");
    await visit("2026-12-28");
    expect(visitors()).toEqual([0]);
    await visit("2027-01-02");
    await visit("2027-01-03");
    expect(visitors()).toEqual([0, 5]);
    expect(sent.filter(([fn]) => fn === "record_human_action")).toHaveLength(3);
  });

  it("counts a return on the seventh day, not on the eighth", async () => {
    await visit("2026-12-01");
    await visit("2026-12-08");
    expect(visitors()).toEqual([0, 7]);
    localStorage.clear();
    sent.length = 0;
    await visit("2026-12-01");
    await visit("2026-12-09");
    expect(visitors()).toEqual([0]);
  });

  it("doesn't call a browser new when it was counted before first days were kept", async () => {
    localStorage.setItem("backstagemap_visit", JSON.stringify({ day: "2026-12-25", actions: ["map"] }));
    await visit("2026-12-26");
    expect(sent).toEqual([["record_human_action", { p_action: "show", p_new_visit: true }]]);
  });
});
