import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sent: Array<[string, Record<string, unknown>]> = [];
const ga = vi.fn();
const recordings = vi.fn();
type Tags = Window & { gtag?: typeof ga; clarity?: typeof recordings; dataLayer?: ArrayLike<unknown>[] };
const browser = window as Tags;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-29T17:00:00Z"));
  vi.stubEnv("VITE_COUNTED_HOSTS", window.location.hostname);
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push([url.split("/").at(-1)!, JSON.parse(String(init.body))]);
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  delete browser.gtag;
  delete browser.clarity;
  delete browser.dataLayer;
  ga.mockClear();
  recordings.mockClear();
  sent.length = 0;
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  delete browser.gtag;
  delete browser.clarity;
  delete browser.dataLayer;
});

const events = (name: string) => ga.mock.calls.filter(([kind, called]) => kind === "event" && called === name);

describe("launch analytics", () => {
  it("uses a value action, not map activity or a sign-in, as activation; dedupes per consented tab", async () => {
    browser.gtag = ga;
    const { countHumanAction, countSight, startAnalyticsSession, setAnalyticsAuthState } = await import("@/lib/humanVisits");
    startAnalyticsSession();
    countHumanAction("open_show");
    countHumanAction("change_filters");
    countHumanAction("start_sign_in");
    countSight("finish_sign_in");
    expect(events("activated")).toHaveLength(0);
    vi.advanceTimersByTime(12_000);
    setAnalyticsAuthState("signed_in");
    countHumanAction("save_show");
    countHumanAction("unsave_show");
    countHumanAction("get_directions");
    expect(events("meaningful_action")).toHaveLength(2);
    expect(events("activated")).toEqual([["event", "activated", expect.objectContaining({ activated_after_ms: 12_000, action_type: "save_show", auth_state: "signed_in" })]]);
    vi.advanceTimersByTime(31 * 60_000);
    countHumanAction("share_show");
    expect(events("activated")).toHaveLength(2);
  });

  it("does not send analytics or Clarity data on owner opt-out, a preview, or GPC", async () => {
    browser.gtag = ga;
    browser.clarity = recordings;
    const { countHumanAction, countSight, setCounted, isCounted } = await import("@/lib/humanVisits");
    history.replaceState(null, "", "/?count=off");
    expect(isCounted()).toBe(false);
    countHumanAction("save_show");
    history.replaceState(null, "", "/");
    setCounted(false);
    countSight("gate_exposure");
    setCounted(true);
    vi.stubEnv("VITE_SAMPLE_DATA", "1");
    countHumanAction("get_directions");
    vi.stubEnv("VITE_SAMPLE_DATA", "");
    Object.defineProperty(navigator, "globalPrivacyControl", { configurable: true, value: true });
    countHumanAction("search_empty", { query_length: 3 });
    delete (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl;
    expect(ga).not.toHaveBeenCalled();
    expect(recordings).not.toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  it("provides independent activation for each consented provider without passing high-cardinality IDs to Clarity", async () => {
    browser.clarity = recordings;
    const { countHumanAction, startAnalyticsSession, analyticsParams, setAnalyticsExperimentVariant } = await import("@/lib/humanVisits");
    const event_id = "00000000-0000-4000-8000-0000000000e1";
    setAnalyticsExperimentVariant("preview");
    history.replaceState(null, "", "/picks");
    startAnalyticsSession();
    countHumanAction("open_show", { event_id, area: "Williamsburg", genre: "jazz" });
    countHumanAction("save_show", { event_id });
    expect(recordings).toHaveBeenCalledWith("event", "picks_click");
    expect(recordings).toHaveBeenCalledWith("set", "experiment_variant", "preview");
    expect(recordings).toHaveBeenCalledWith("event", "activated");
    expect(JSON.stringify(recordings.mock.calls)).not.toContain(event_id);
    expect(analyticsParams({ event_id, area: "Williamsburg", genre: "jazz", day_offset: 1 })).toMatchObject({
      origin_screen: "picks", event_id, area: "Williamsburg", genre: "jazz", day_offset: 1,
    });
    browser.gtag = ga;
    startAnalyticsSession();
    countHumanAction("save_show", { event_id });
    expect(events("activated")).toHaveLength(1);
    expect(recordings.mock.calls.filter((args) => args[0] === "event" && args[1] === "activated")).toHaveLength(1);
  });

  it("strips unapproved fields and arbitrary strings even from caller-provided metadata", async () => {
    const { analyticsParams } = await import("@/lib/humanVisits");
    expect(analyticsParams({
      event_id: "person@example.com", genre: "private text", area: "123 Main Street", result_count: 3,
      search_term: "person@example.com", email: "person@example.com", url: "https://example.com/?code=x",
    } as never)).toEqual({ origin_screen: "map", auth_state: "guest", experiment_variant: "preview", result_count: 3 });
  });

  it("counts Product Hunt attribution without identifiers and activation once in the campaign tab", async () => {
    const { campaignFor, startAdVisit, countHumanAction } = await import("@/lib/humanVisits");
    history.replaceState(null, "", "/?utm_source=producthunt&utm_medium=referral&utm_campaign=launch");
    expect(campaignFor(new URLSearchParams(location.search))).toBe("producthunt_launch");
    expect(campaignFor(new URLSearchParams("utm_source=other&utm_medium=referral&utm_campaign=launch"))).toBeUndefined();
    expect(campaignFor(new URLSearchParams("utm_medium=cpc&utm_campaign=person@example.com"))).toBe("other");
    startAdVisit();
    history.replaceState(null, "", "/event/00000000-0000-4000-8000-0000000000e1");
    startAdVisit();
    countHumanAction("open_venue_listing");
    countHumanAction("get_directions");
    expect(sent.filter(([fn]) => fn === "record_ad_visit").map(([, body]) => body)).toEqual([
      { p_step: "arrived", p_campaign: "producthunt_launch" },
      { p_step: "ticket", p_campaign: "producthunt_launch" },
      { p_step: "activated", p_campaign: "producthunt_launch" },
    ]);
  });

  it("does not classify generic provider pages or venue URLs as actual ticket clicks", async () => {
    const { listingAnalytics } = await import("@/lib/humanVisits");
    expect(listingAnalytics("https://www.eventbrite.com/e/sample-tickets-1", "https://venue.example/")).toBe("ticket");
    expect(listingAnalytics("https://dice.fm", "https://venue.example/")).toBe("event_source");
    expect(listingAnalytics("https://fake-eventbrite.com/e/one", "https://venue.example/")).toBe("event_source");
    expect(listingAnalytics(null, "https://venue.example/")).toBe("venue_site");
  });

  it("hands explicit sanitized pageviews and allowlisted campaign fields to GA", async () => {
    history.replaceState(null, "", "/?utm_source=producthunt&utm_medium=referral&utm_campaign=launch&utm_term=private@example.com");
    const { campaignParams, startAllowed, recordPageView } = await import("@/lib/consent");
    expect(campaignParams()).toEqual({ campaign_source: "producthunt", campaign_medium: "referral", campaign_name: "launch" });
    // No network: jsdom doesn't fetch inserted scripts and the fetch mock above catches API calls.
    startAllowed("always");
    history.replaceState(null, "", "/event/00000000-0000-4000-8000-0000000000e1/title?code=private");
    recordPageView();
    history.replaceState(null, "", "/event/00000000-0000-4000-8000-0000000000e1/title?anything=private");
    recordPageView();
    const layer = (browser.dataLayer ?? []).map((args) => Array.from(args));
    const pageViews = layer.filter(([kind, name]) => kind === "event" && name === "page_view");
    expect(pageViews).toHaveLength(2);
    expect(JSON.stringify(pageViews)).not.toContain("private");
    expect(JSON.stringify(layer)).not.toContain("private@example.com");
    expect(pageViews[1][2]).toMatchObject({
      origin_screen: "event", page_location: location.origin + "/event/00000000-0000-4000-8000-0000000000e1",
    });
  });
});
