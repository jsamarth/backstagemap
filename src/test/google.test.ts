import type { VercelRequest, VercelResponse } from "@vercel/node";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import handler from "@api/google";

async function ask(body: unknown, method = "POST") {
  const res = { code: 0, body: {} as Record<string, string>, headers: {} as Record<string, string> };
  const response = {
    setHeader: (name: string, value: string) => void (res.headers[name] = value),
    status: (code: number) => ((res.code = code), response),
    send: (text: string) => ((res.body = JSON.parse(text)), response),
  };
  await handler({ method, body } as VercelRequest, response as unknown as VercelResponse);
  return res;
}
const good = { code: "one-time", verifier: "v", redirect: "https://www.backstagemap.com/signed-in" };
const google = vi.fn();

beforeEach(() => {
  vi.stubEnv("VITE_GOOGLE_CLIENT_ID", "client");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
  vi.stubGlobal("fetch", google.mockReset());
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("trades the code for Google's proof, and hands back nothing else", async () => {
  google.mockResolvedValue(Response.json({ id_token: "proof", access_token: "private" }));
  const res = await ask(good);
  expect(res).toMatchObject({ code: 200, body: { token: "proof" }, headers: { "Cache-Control": "private, no-store" } });
  expect(Object.keys(res.body)).toEqual(["token"]);
  const [url, sent] = google.mock.calls[0];
  expect(url).toBe("https://oauth2.googleapis.com/token");
  expect(Object.fromEntries(sent.body)).toEqual({
    grant_type: "authorization_code", code: "one-time", code_verifier: "v", redirect_uri: good.redirect, client_id: "client", client_secret: "secret",
  });
});

test("says no without giving away why", async () => {
  google.mockResolvedValue(Response.json({ error: "invalid_grant" }, { status: 400 }));
  expect((await ask(good)).code).toBe(400);
  google.mockRejectedValue(new Error("offline"));
  expect((await ask(good)).code).toBe(502);
  google.mockClear();
  for (const body of [undefined, {}, { ...good, code: 5 }]) expect((await ask(body)).code).toBe(400);
  expect((await ask(good, "GET")).code).toBe(400);
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
  expect((await ask(good)).code).toBe(503);
  expect(google).not.toHaveBeenCalled();
});
