import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { expect, it } from "vitest";

const API = resolve(__dirname, "../../api");

/** Every file that the given one loads, directly or through others. */
function loads(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const [, path] of readFileSync(file, "utf8").matchAll(/from "(\.[^"]+)"/g)) {
    const next = resolve(dirname(file), path.replace(/\.js$/, ".ts"));
    if (existsSync(next)) loads(next, seen);
  }
  return seen;
}

it("keeps the scraper out of everything Vercel serves, because its policy bans scraping", () => {
  const served = [API, join(API, "cron")].flatMap((dir) =>
    readdirSync(dir).filter((f) => f.endsWith(".ts")).map((f) => join(dir, f)),
  );
  expect(served.length).toBeGreaterThan(3);
  for (const file of served) {
    for (const scraper of ["pipeline.ts", "coverage.ts", "robots.ts", "findVenues.ts"]) {
      expect([...loads(file)], file).not.toContain(join(API, "_lib", scraper));
    }
  }
});
