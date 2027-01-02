import { describe, expect, it, vi } from "vitest";
import { createSnapshotReader, publishSnapshot, snapshotPublicCache, SnapshotMissing, validateSnapshot, type ListingsSnapshot, type SnapshotStore } from "@api/_lib/listingsSnapshot";
import type { SupabaseClient } from "@supabase/supabase-js";

const NOW = new Date("2027-01-02T19:00:00Z");
const venue = { id: "00000000-0000-4000-8000-000000000001", name: "Room", address: "1 Street, Brooklyn, NY", neighborhood: "williamsburg", latitude: 40.7, longitude: -73.9, website_url: "https://venue.example" };
const row = (i: number) => ({
  id: `00000000-0000-4001-8000-${String(i).padStart(12, "0")}`, venue_id: venue.id, recurring_id: null,
  date: "2027-01-03", event_name: `Live Quartet ${i}`, artist_name: null, time_start: "20:00:00", time_end: null,
  later_times: [], genres: ["jazz"], event_type: "live_band" as const, price_type: "free" as const,
  price_amount: null, price_confidence: null, source_url: "https://venue.example/events", hidden_reason: null,
  minimum_spend_required: false, minimum_spend_amount: null, venues: venue,
});
const sample = (n = 120, publishedAt = NOW.toISOString()): ListingsSnapshot => ({
  version: 1, publishedAt, from: "2026-12-03", shows: Array.from({ length: n }, (_,i) => row(i)), venues: [venue],
});

function fixtureStore(value: unknown): SnapshotStore & { read: ReturnType<typeof vi.fn>; write: ReturnType<typeof vi.fn> } {
  return { read: vi.fn(async () => value), write: vi.fn(async () => {}) };
}

function database(shows: ListingsSnapshot["shows"], options: { fail?: boolean; wrongCount?: boolean } = {}): SupabaseClient {
  return { from(table: string) {
    const rows = table === "shows" ? shows : [venue];
    const query = {
      select: () => query, gte: () => query, is: () => query, order: () => query, range: () => query,
      returns: async () => ({ data: rows, count: rows.length + (options.wrongCount ? 1 : 0), error: options.fail ? new Error("DB unavailable") : null }),
    };
    return query;
  } } as unknown as SupabaseClient;
}

describe("snapshot validation and guarded publishing", () => {
  it("strips unknown fields; rejects hidden, orphaned, duplicate and missing rows", () => {
    const s = sample();
    const extra = { ...s, shows: s.shows.map(e => ({...e, description: "not public"})) };
    expect(validateSnapshot(extra, NOW).shows[0]).not.toHaveProperty("description");
    expect(() => validateSnapshot(sample(10), NOW)).toThrow();
    expect(() => validateSnapshot({...s, shows: [{...s.shows[0], hidden_reason:"hidden"}, ...s.shows.slice(1)]}, NOW)).toThrow();
    expect(() => validateSnapshot({...s, venues: []}, NOW)).toThrow();
    expect(() => validateSnapshot({...s, shows: [s.shows[0], ...s.shows]}, NOW)).toThrow();
  });
  it("writes a complete first snapshot only when the database has delivered enough rows", async () => {
    const store = fixtureStore(null);
    store.read.mockRejectedValue(new SnapshotMissing());
    await expect(publishSnapshot(database(sample().shows), store, NOW)).resolves.toMatchObject({ shows: 120, venues: 1 });
    expect(store.write).toHaveBeenCalledTimes(1);
  });
  it("never overwrites known-good data on DB error, changed counts or major drop", async () => {
    const store = fixtureStore(sample(400));
    for (const db of [database(sample().shows, {fail:true}), database(sample().shows,{wrongCount:true}), database(sample().shows)]) {
      await expect(publishSnapshot(db, store, NOW)).rejects.toThrow();
      expect(store.write).not.toHaveBeenCalled();
    }
  });
});

describe("read path", () => {
  it("coalesces concurrent cold reads and reuses a local copy", async () => {
    const store = fixtureStore(sample());
    const read = createSnapshotReader(() => store, () => NOW.getTime());
    const results = await Promise.all(Array.from({length:20}, () => read()));
    expect(results.every(r => r.shows.length === 120)).toBe(true);
    await read();
    expect(store.read).toHaveBeenCalledTimes(1);
  });
  it("uses the previous snapshot when R2 fails, then fails closed after hard expiration", async () => {
    let time = NOW.getTime();
    const store = fixtureStore(sample());
    const read = createSnapshotReader(() => store, () => time);
    await read();
    store.read.mockRejectedValue(new Error("R2 unavailable"));
    time += 3 * 60_000;
    expect((await read()).shows).toHaveLength(120);
    time += 6 * 60 * 60_000;
    await expect(read()).rejects.toThrow();
  });
  it("a cold reader serves persisted last-good data when DB is down and refuses old data", async () => {
    const store = fixtureStore(sample());
    let time = NOW.getTime() + 2 * 60 * 60_000;
    const read = createSnapshotReader(() => store, () => time);
    expect((await read()).shows).toHaveLength(120);
    time += 5 * 60 * 60_000;
    await expect(read()).rejects.toThrow("expired");
  });
  it("recovers after missing configuration or object", async () => {
    let configured = false;
    const store = fixtureStore(sample());
    const read = createSnapshotReader(() => { if (!configured) throw Error("not configured"); return store; }, () => NOW.getTime());
    await expect(read()).rejects.toThrow();
    configured = true;
    await expect(read()).resolves.toMatchObject({version:1});
  });
  it("never caches beyond the hard expiration and retains metadata-free legacy behavior", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(NOW.getTime() + 6 * 60 * 60_000 - 30_000);
      expect(snapshotPublicCache(sample(), "legacy")).toBe("public, s-maxage=30, stale-while-revalidate=0");
      expect(snapshotPublicCache(sample(), "legacy", 10, false)).toBe("public, s-maxage=10");
      expect(snapshotPublicCache(null,"legacy")).toBe("legacy");
    } finally { vi.useRealTimers(); }
  });
});

it("round-trips the compressed object through signed R2 GET/PUT without public URLs", async () => {
  const { webcrypto } = await import("node:crypto");
  const { r2Store } = await import("@api/_lib/listingsSnapshot");
  vi.stubGlobal("crypto", webcrypto);
  // Vitest uses jsdom's AbortSignal with Node's Request; test signing and compressed bytes
  // without crossing those two incompatible signal implementations.
  const NativeRequest = Request;
  vi.stubGlobal("Request", class extends NativeRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      const { signal: _signal, ...rest } = init ?? {};
      void _signal;
      super(input, rest);
    }
  });
  vi.stubEnv("R2_LISTINGS_ACCOUNT_ID", "abcdef1234567890abcdef1234567890");
  vi.stubEnv("R2_LISTINGS_BUCKET", "test-data");
  vi.stubEnv("R2_LISTINGS_ACCESS_KEY_ID", "test-id");
  vi.stubEnv("R2_LISTINGS_SECRET_ACCESS_KEY", "test-secret");
  let bytes: ArrayBuffer | null = null;
  const fakeFetch = vi.fn(async (request: Request) => {
    expect(request.url).toBe("https://abcdef1234567890abcdef1234567890.r2.cloudflarestorage.com/test-data/listings/v1.json.gz");
    expect(request.headers.get("authorization")).toContain("AWS4-HMAC-SHA256");
    if (request.method === "PUT") {
      expect(request.headers.get("content-type")).toBe("application/gzip");
      bytes = await request.arrayBuffer();
      return new Response(null, {status:200});
    }
    return bytes ? new Response(bytes) : new Response(null,{status:404});
  });
  vi.stubGlobal("fetch",fakeFetch);
  try {
    const store = r2Store();
    await expect(store.read()).rejects.toThrow(SnapshotMissing);
    await store.write(sample());
    expect(validateSnapshot(await store.read(),NOW)).toEqual(sample());
    expect(fakeFetch).toHaveBeenCalledTimes(3);
  } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
});
