import { execFileSync } from "node:child_process";

export interface LocalSupabase {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}

let cached: LocalSupabase | null = null;

/**
 * Address and keys of the test copy that `supabase start` runs in Docker.
 * Refuses anything that isn't on this machine, so the tests can't touch the live database.
 */
export function localSupabase(): LocalSupabase {
  if (cached) return cached;
  let out: string;
  try {
    out = execFileSync("bunx", ["supabase@3.8.0", "status", "-o", "json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    throw new Error("The local test database isn't running. Start it with: bun run test:db");
  }
  const status = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1));
  const host = new URL(status.API_URL).hostname;
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error(`Refusing to run tests against ${host}: only a local database is allowed.`);
  }
  cached = { url: status.API_URL, anonKey: status.ANON_KEY, serviceRoleKey: status.SERVICE_ROLE_KEY };
  return cached;
}
