import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sent: Record<string, string>[] = [];
const OURS = `${window.location.origin}/assets/app-abc123.js:1:234`;

/** An error as the browser would throw it from the script at `place`. */
function brokenAt(place: string, message = "x is undefined", name = "TypeError") {
  const error = Object.assign(new Error(message), { name });
  error.stack = `${name}: ${message}\n    at render (${place})\n    at run (${OURS})`;
  return error;
}
const throwInPage = (error: unknown) => window.dispatchEvent(new ErrorEvent("error", { error }));
const reject = (reason: unknown) => window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason }));

describe("errors in a visitor's browser", () => {
  const added: [string, EventListener][] = [];

  beforeEach(async () => {
    vi.resetModules();
    vi.stubEnv("VITE_COUNTED_HOSTS", window.location.hostname);
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      expect(url).toMatch(/\/rpc\/record_browser_error$/);
      sent.push(JSON.parse(String(init.body)));
      return Promise.resolve();
    });
    localStorage.clear();
    sent.length = 0;
    window.history.replaceState(null, "", "/event/some-id/some-show?night=2026-12-29");
    const add = window.addEventListener.bind(window);
    vi.spyOn(window, "addEventListener").mockImplementation((type: string, listener: EventListener) => {
      added.push([type, listener]);
      add(type, listener);
    });
    (await import("@/lib/browserErrors")).watchForErrors();
  });
  afterEach(() => {
    added.splice(0).forEach(([type, listener]) => window.removeEventListener(type, listener));
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("reports one in our code, thrown or in a promise, with the kind of page only", () => {
    throwInPage(brokenAt(OURS));
    reject(brokenAt(OURS, "no such show", "RangeError"));
    expect(sent).toEqual([
      { p_message: "TypeError: x is undefined", p_place: "app-abc123.js:1:234", p_page: "/event" },
      { p_message: "RangeError: no such show", p_place: "app-abc123.js:1:234", p_page: "/event" },
    ]);
  });

  it("leaves out extensions, other scripts and what isn't a break", () => {
    throwInPage(brokenAt("chrome-extension://abc/content.js:1:2"));
    throwInPage(brokenAt("https://www.googletagmanager.com/gtag/js:1:2"));
    throwInPage(brokenAt(`${window.location.origin}/event/some-id:1:2`));
    throwInPage(brokenAt(OURS, "ResizeObserver loop completed with undelivered notifications."));
    throwInPage(null);
    reject(brokenAt(OURS, "Failed to fetch"));
    reject(brokenAt(OURS, "The user aborted a request.", "AbortError"));
    reject("just text");
    expect(sent).toEqual([]);
  });

  it("does report a part of the site that didn't arrive", () => {
    const error = new TypeError(`Failed to fetch dynamically imported module: ${window.location.origin}/assets/map.js`);
    error.stack = `TypeError: ${error.message}`;
    reject(error);
    expect(sent).toMatchObject([{ p_place: "map.js" }]);
  });

  it("keeps email addresses and what follows a web address in the browser", () => {
    throwInPage(brokenAt(OURS, `sam@example.com asked https://api.example.com/find?q=secret#part ${"x".repeat(300)}`));
    expect(sent[0].p_message).toMatch(/^TypeError: \[email\] asked https:\/\/api\.example\.com\/find x+$/);
    expect(sent[0].p_message).toHaveLength(200);
  });

  it("reports each error once, and at most three from one page load", () => {
    for (const message of ["a", "a", "b", "c", "d"]) throwInPage(brokenAt(OURS, message));
    expect(sent.map((e) => e.p_message)).toEqual(["TypeError: a", "TypeError: b", "TypeError: c"]);
  });

  it("says nothing from a browser that asked not to be counted", () => {
    localStorage.setItem("backstagemap_dont_count", "1");
    throwInPage(brokenAt(OURS));
    expect(sent).toEqual([]);
  });
});
