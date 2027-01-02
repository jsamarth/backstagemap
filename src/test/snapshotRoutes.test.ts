import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { tonightNyc } from "@api/_lib/nights";
import { addDays } from "@api/_lib/scrapeRules";
import type { ListingsSnapshot } from "@api/_lib/listingsSnapshot";

const { snapshot, auth, fetchSpy } = vi.hoisted(() => ({ snapshot: vi.fn(), auth: vi.fn(), fetchSpy: vi.fn() }));
vi.mock("@api/_lib/listingsSnapshot", async importOriginal => ({
  ...(await importOriginal<typeof import("@api/_lib/listingsSnapshot")>()), currentSnapshot: snapshot,
}));
vi.mock("@api/_lib/accounts", () => ({ signedInUser: auth }));
vi.mock("@api/_lib/signInOn", () => ({ SIGN_IN_ON: true }));
vi.mock("@api/_lib/supabase", () => ({ listingsClient: () => ({ from: fetchSpy }) }));

const venue = { id: "00000000-0000-4000-8000-000000000001", name:"Room", address:"NYC", neighborhood:"williamsburg", latitude:40.7, longitude:-73.9, website_url:null };
const recurringId = "00000000-0000-4000-8000-000000000011";
function makeSnapshot(): ListingsSnapshot {
  const today = tonightNyc();
  const shows = Array.from({length:10}, (_,i) => ({
    id: `00000000-0000-4001-8000-${String(i).padStart(12,"0")}`, venue_id:venue.id, recurring_id:recurringId, event_name:`Live Quartet ${i}`, artist_name:null,
    date:addDays(today, i < 5 ? 0 : 1), time_start:"23:00:00", time_end:null, later_times:[], event_type:"live_band" as const, price_type:"free" as const,
    price_amount:null, price_confidence:null, genres:["jazz"], source_url:null, hidden_reason:null, minimum_spend_required:false, minimum_spend_amount:null, venues:venue,
  }));
  return {version:1, publishedAt:new Date().toISOString(), from:addDays(today,-30), shows, venues:[venue]};
}
const request = async (name: "shows" | "listing", query: Record<string,string>, method = "GET", body?: unknown) => {
  const handler = name === "shows" ? (await import("@api/shows")).default : (await import("@api/listing")).default;
  const headers: Record<string,string> = {};
  let status = 0, result: unknown;
  const res = {setHeader: (k:string, v:string) => {headers[k]=v; return res;}, status:(n:number)=>{status=n;return res;}, send:(s:string)=>{result=JSON.parse(s);return res;}};
  await handler({query,method,body,headers:{}} as never, res as never);
  return {status, result, headers};
};
beforeEach(() => {
  vi.useFakeTimers({toFake:["Date"]});
  vi.setSystemTime(new Date("2027-01-02T19:00:00Z"));
  snapshot.mockResolvedValue(makeSnapshot());
  auth.mockResolvedValue(null);
  fetchSpy.mockReset().mockImplementation(() => { throw Error("DB must not be read"); });
});
afterEach(() => { vi.useRealTimers(); });
it("uses only the snapshot for today, counts and filtered guest previews",async()=>{
  const today=tonightNyc(), tomorrow=addDays(today,1);
  const tonight=await request("shows",{from:today,to:today});
  expect(tonight.status).toBe(200);
  expect(tonight.result).toHaveLength(5);
  expect(tonight.headers["X-Listings-Source"]).toBe("snapshot");
  const preview=await request("shows",{from:tomorrow,to:tomorrow,preview:"1"});
  expect(preview.result).toMatchObject({shows: expect.any(Array),counts:{[tomorrow]:5}});
  expect((preview.result as {shows:unknown[]}).shows).toHaveLength(3);
  expect((await request("shows",{counts:"1"})).result).toMatchObject({[today]:5,[tomorrow]:5});
  expect((await request("shows",{from:tomorrow,to:tomorrow})).result).toEqual([]);
  expect(fetchSpy).not.toHaveBeenCalled();
});
it("returns a private search result and never reveals full results before auth",async()=>{
  const tomorrow=addDays(tonightNyc(),1);
  expect((await request("shows",{from:tomorrow,full:"1"})).status).toBe(401);
  const search=await request("shows",{from:tomorrow,preview:"1"},"POST",{search:"Quartet"});
  expect(search.headers["Cache-Control"]).toBe("private, no-store");
  auth.mockResolvedValue("user");
  const full=await request("shows",{from:tomorrow,full:"1"});
  expect(full.result).toHaveLength(5);
  expect(full.headers["Cache-Control"]).toBe("private, no-store");
  expect(fetchSpy).not.toHaveBeenCalled();
});
it("preserves public details, capped venue and recurring previews, venue index",async()=>{
  const today=tonightNyc();
  const venueResult=await request("listing",{venue:venue.id});
  expect((venueResult.result as {shows:unknown[]}).shows).toHaveLength(8);
  expect((await request("listing",{dates:recurringId})).result).toHaveLength(8);
  expect((await request("listing",{show:makeSnapshot().shows[9].id})).result).toMatchObject({id:makeSnapshot().shows[9].id});
  expect((await request("listing",{venues:"1"})).result).toMatchObject([{id:venue.id,next:today}]);
  expect(fetchSpy).not.toHaveBeenCalled();
});
it("never hits the DB when the enabled snapshot fails",async()=>{
  snapshot.mockRejectedValue(Error("R2 unavailable"));
  const result=await request("shows",{from:tonightNyc()});
  expect(result.status).toBe(503);
  expect(result.headers["Cache-Control"]).toBe("no-store");
  expect(fetchSpy).not.toHaveBeenCalled();
});
