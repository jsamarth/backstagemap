/**
 * Who may start the scheduled jobs:
 * - Vercel Schedules / Cron Jobs, which send `Authorization: Bearer <CRON_SECRET>`.
 * - The GitHub Actions workflow .github/workflows/scheduler.yml, which sends a GitHub
 *   OIDC token. GitHub signs it, so no shared secret is needed: we check the signature,
 *   that it comes from this repo's main branch and that workflow, and that it was a
 *   scheduled or manual run (pull requests from forks can't get such a token).
 */
import { createRemoteJWKSet, jwtVerify } from "jose";

const GITHUB_ISSUER = "https://token.actions.githubusercontent.com";
export const GITHUB_AUDIENCE = "backstagemap-scheduler";
const REPO = "jsamarth/backstagemap";
const WORKFLOW_PREFIX = `${REPO}/.github/workflows/scheduler.yml@`;

const jwks = createRemoteJWKSet(new URL(`${GITHUB_ISSUER}/.well-known/jwks`));

export type Caller = "vercel" | "github" | null;

export function isTrustedGithubClaims(claims: Record<string, unknown>): boolean {
  return (
    claims.repository === REPO &&
    claims.ref === "refs/heads/main" &&
    typeof claims.workflow_ref === "string" &&
    claims.workflow_ref.startsWith(WORKFLOW_PREFIX) &&
    (claims.event_name === "schedule" || claims.event_name === "workflow_dispatch")
  );
}

export async function scheduleCaller(authorization: string | undefined): Promise<Caller> {
  if (!authorization?.startsWith("Bearer ")) {
    console.warn("[schedule-auth] rejected request: no bearer token");
    return null;
  }
  const token = authorization.slice("Bearer ".length).trim();

  // Trimmed on both sides: HTTP drops trailing spaces from the header Vercel sends.
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && token === secret) return "vercel";

  if (token.split(".").length !== 3) {
    // Without this line a rejected Vercel run leaves no trace in the logs.
    console.warn(`[schedule-auth] rejected secret: ${secret ? "it doesn't match CRON_SECRET" : "CRON_SECRET is empty"}`);
    return null;
  }
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: GITHUB_ISSUER, audience: GITHUB_AUDIENCE });
    if (isTrustedGithubClaims(payload)) return "github";
    console.warn(
      `[schedule-auth] GitHub token from an untrusted run: ${JSON.stringify({ repository: payload.repository, ref: payload.ref, workflow_ref: payload.workflow_ref, event_name: payload.event_name })}`,
    );
    return null;
  } catch (err) {
    console.warn(`[schedule-auth] rejected token: ${(err as Error).message}`);
    return null;
  }
}
