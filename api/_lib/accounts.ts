import type { VercelRequest } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";

const auth = createClient(
  process.env.VITE_SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
).auth;

export const tokenOf = (req: VercelRequest) => req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1] ?? null;

/** The id of the visitor who sent this request, or null when they aren't signed in. Throws when that can't be checked. */
export async function signedInUser(req: VercelRequest): Promise<string | null> {
  const token = tokenOf(req);
  if (!token) return null;
  // Left to itself, getClaims throws for an expired token as if the check had failed.
  const { data, error } = await auth.getClaims(token, { allowExpired: true });
  if (error?.name === "AuthRetryableFetchError") throw error;
  if (data && data.claims.exp * 1000 <= Date.now()) return null;
  // The public key is a token too, but not a person's.
  return !error && data?.claims.role === "authenticated" ? data.claims.sub : null;
}
