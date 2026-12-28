import { generateKeyPairSync, sign } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { tonightNyc } from "@api/_lib/nights";
import { addDays } from "@api/_lib/scrapeRules";

const SITE = "https://test.supabase.co";
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString("base64url");

function token(expiresIn: number) {
  const signed = `${encode({ alg: "ES256", kid: "k", typ: "JWT" })}.${encode({ sub: "visitor", role: "authenticated", exp: Math.floor(Date.now() / 1000) + expiresIn })}`;
  return `${signed}.${sign("sha256", Buffer.from(signed), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

let databaseIsDown = false;
const show = { id: "1", date: addDays(tonightNyc(), 3), event_name: "Later show", hidden_reason: null };

async function ask(bearer: string) {
  const { default: handler } = await import("@api/shows");
  let status = 0;
  let body = "";
  const res = { setHeader: () => res, status: (code: number) => ((status = code), res), send: (sent: string) => ((body = sent), res) };
  await handler({ query: { from: tonightNyc(), full: "1" }, headers: { authorization: `Bearer ${bearer}` } } as never, res as never);
  return { status, body };
}

beforeEach(() => {
  databaseIsDown = false;
  vi.resetModules();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("VITE_SUPABASE_URL", SITE);
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "public");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    if (String(input).includes("jwks.json")) return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k", alg: "ES256", key_ops: ["verify"] }] });
    return databaseIsDown ? Response.json({ message: "down" }, { status: 500 }) : Response.json([show]);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("asks someone whose session ran out to sign in again, instead of failing", async () => {
  expect((await ask(token(3600))).status).toBe(200);
  expect((await ask(token(-10))).status).toBe(401);
});

it("goes on with the list it has when the database fails, and recovers", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const bearer = token(7200);
  await ask(bearer);

  databaseIsDown = true;
  vi.setSystemTime(Date.now() + 11 * 60_000);
  const during = await ask(bearer);
  expect(during.status).toBe(200);
  expect(during.body).toContain("Later show");

  databaseIsDown = false;
  show.event_name = "Newer show";
  vi.setSystemTime(Date.now() + 2 * 60_000);
  expect((await ask(bearer)).body).toContain("Newer show");
});

it("says so when the database fails before there is any list", async () => {
  databaseIsDown = true;
  expect((await ask(token(3600))).status).toBe(503);
  databaseIsDown = false;
  expect((await ask(token(3600))).status).toBe(200);
});
