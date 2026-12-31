// Serves the built site the way Vercel does: files first, then vercel.json's redirects and
// rewrites, with the functions in api/ run for real. Start it with bun after a build.

import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import account from "../api/account";
import country from "../api/country";
import google from "../api/google";
import health from "../api/health";
import listing from "../api/listing";
import seo from "../api/seo";
import shows from "../api/shows";
import sitemap from "../api/sitemap";
import { nycOffset } from "../api/_lib/seo";
import config from "../vercel.json";

// The sample shows are for tonight, and pages leave out what is over. So here it is always 5 PM.
const RealDate = Date;
const fivePm = (() => {
  const night = new RealDate(RealDate.now() - 3 * 3_600_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  return RealDate.parse(`${night}T17:00:00${nycOffset(night)}`);
})();
const shift = fivePm - RealDate.now();
globalThis.Date = class extends RealDate {
  constructor(...args: []) {
    super(...((args.length ? args : [RealDate.now() + shift]) as []));
  }
  static now = () => RealDate.now() + shift;
} as DateConstructor;

const PORT = Number(process.env.PORT ?? 8091);
const FUNCTIONS: Record<string, typeof seo> = {
  "/api/account": account,
  "/api/country": country,
  "/api/google": google,
  "/api/health": health,
  "/api/listing": listing,
  "/api/seo": seo,
  "/api/shows": shows,
  "/api/sitemap": sitemap,
};
const MIME: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
};

/** Matches the small part of Vercel's path syntax that vercel.json uses. */
function match(source: string, pathname: string): Record<string, string> | null {
  const names: string[] = [];
  const pattern = source.replace(/:(\w+)(\([^)]*\))?/g, (_, name, group) => {
    names.push(name);
    return group ?? "([^/]+)";
  });
  const found = pathname.match(new RegExp(`^${pattern}$`));
  return found && Object.fromEntries(names.map((name, i) => [name, found[i + 1]]));
}

const fill = (to: string, params: Record<string, string>) => to.replace(/:(\w+)/g, (all, name) => params[name] ?? all);

createServer(async (req, res) => {
  let url = new URL(req.url!, `http://127.0.0.1:${PORT}`);
  const file = () => path.join("dist", path.normalize(url.pathname));
  const isFile = () => existsSync(file()) && statSync(file()).isFile();

  for (const { source, destination } of config.redirects) {
    const params = match(source, url.pathname);
    if (params) return res.writeHead(307, { Location: fill(destination, params) }).end();
  }
  for (const { source, headers } of config.headers) {
    if (match(source, url.pathname)) headers.forEach(({ key, value }) => res.setHeader(key, value));
  }
  if (!isFile()) {
    for (const { source, destination } of config.rewrites) {
      const params = match(source, url.pathname);
      if (!params) continue;
      const to = new URL(fill(destination, params), url);
      url.searchParams.forEach((value, key) => to.searchParams.has(key) || to.searchParams.set(key, value));
      url = to;
      break;
    }
  }
  if (isFile()) {
    res.setHeader("Content-Type", MIME[path.extname(file())] ?? "application/octet-stream");
    return res.end(readFileSync(file()));
  }
  const run = FUNCTIONS[url.pathname];
  if (!run) return res.writeHead(404).end("No such function");

  const query = Object.fromEntries(url.searchParams);
  const response = Object.assign(res, {
    status: (code: number) => ((res.statusCode = code), response),
    send: (body: string) => (res.end(body), response),
    json: (body: unknown) => (res.setHeader("Content-Type", "application/json"), res.end(JSON.stringify(body)), response),
  });
  let text = "";
  for await (const chunk of req) text += chunk;
  const body = text ? JSON.parse(text) : undefined;
  await run(Object.assign(req, { query, body }) as never, response as never);
}).listen(PORT, "127.0.0.1", () => console.log(`Built site on http://127.0.0.1:${PORT}`));
