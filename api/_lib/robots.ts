// Follows each site's robots.txt (RFC 9309) before the scraper reads a page there.

/** The name a site can use in robots.txt to address the scraper. Part of USER_AGENT in pipeline.ts. */
export const ROBOT_NAME = "BackstageMapBot";

/** The site asks robots not to read this page. Not a failure: the venue isn't broken. */
export class RobotsBlockedError extends Error {}

export type RobotsRule = { allow: boolean; path: string };

/** The rules that apply to the scraper: the groups that name it, or else the "*" groups. */
export function rulesFor(robotsTxt: string, robot = ROBOT_NAME): RobotsRule[] {
  const own: RobotsRule[] = [];
  const everyone: RobotsRule[] = [];
  let named = false;
  let agents: string[] = [];
  let readingAgents = false;
  for (const raw of robotsTxt.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const colon = line.indexOf(":");
    if (colon < 1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (!readingAgents) agents = [];
      readingAgents = true;
      const agent = value.toLowerCase().split("/")[0].trim();
      agents.push(agent);
      if (agent === robot.toLowerCase()) named = true;
    } else if (key === "allow" || key === "disallow") {
      readingAgents = false;
      if (!value) continue; // An empty rule means nothing is off limits.
      const rule = { allow: key === "allow", path: value };
      if (agents.includes(robot.toLowerCase())) own.push(rule);
      if (agents.includes("*")) everyone.push(rule);
    }
  }
  return named ? own : everyone;
}

function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const source = (anchored ? pattern.slice(0, -1) : pattern)
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${source}${anchored ? "$" : ""}`).test(path);
}

/** The longest matching rule wins, and "allow" wins a tie. No match means allowed. */
export function isPathAllowed(rules: RobotsRule[], path: string): boolean {
  let best: RobotsRule | null = null;
  for (const rule of rules) {
    if (!matches(rule.path, path)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return best?.allow ?? true;
}

const FETCH_TIMEOUT_MS = 8_000;
const cache = new Map<string, Promise<RobotsRule[]>>();

/**
 * A site with no readable robots.txt has set no rules. If its server is down, reading the page
 * itself will fail too and be reported there.
 */
async function fetchRules(origin: string, userAgent: string): Promise<RobotsRule[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${origin}/robots.txt`, {
      headers: { "user-agent": userAgent },
      redirect: "follow",
      signal: controller.signal,
    });
    if (!res.ok || (res.headers.get("content-type") ?? "").includes("html")) return [];
    return rulesFor(await res.text());
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** Whether the site's robots.txt lets the scraper read this page. Asks each site once per run. */
export async function robotsAllow(url: string, userAgent: string): Promise<boolean> {
  const { origin, pathname, search } = new URL(url);
  let rules = cache.get(origin);
  if (!rules) {
    rules = fetchRules(origin, userAgent);
    cache.set(origin, rules);
  }
  return isPathAllowed(await rules, pathname + search);
}

/** Sites change robots.txt, and a warm function keeps its memory between runs. */
export function forgetRobots(): void {
  cache.clear();
}
