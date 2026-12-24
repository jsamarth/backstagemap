import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scheduleCaller } from "../../api/_lib/scheduleAuth";

describe("scheduleCaller", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("accepts Vercel's secret even when the setting has a trailing space", async () => {
    vi.stubEnv("CRON_SECRET", "a-long-random-secret ");
    expect(await scheduleCaller("Bearer a-long-random-secret")).toBe("vercel");
  });

  it("rejects and logs a wrong secret, a blank setting and a missing token", async () => {
    vi.stubEnv("CRON_SECRET", "a-long-random-secret");
    expect(await scheduleCaller("Bearer nope")).toBeNull();
    vi.stubEnv("CRON_SECRET", "  ");
    expect(await scheduleCaller("Bearer ")).toBeNull();
    expect(await scheduleCaller(undefined)).toBeNull();
    expect(console.warn).toHaveBeenCalledTimes(3);
  });
});
