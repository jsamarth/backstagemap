import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const WAIT_MS = 8_000;

/** Gives up on a database that doesn't answer, so that requests from visitors don't pile up on it. */
const impatientFetch: typeof fetch = (input, init) => {
  const limit = AbortSignal.timeout(WAIT_MS);
  return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit });
};

/** Full access to the database, past row-level security. For server code only. */
export function serviceClient(bounded = false): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase URL or service role key is not set");
  return createClient(url, key, { auth: { persistSession: false }, ...(bounded && { global: { fetch: impatientFetch } }) });
}

/**
 * Reads listings for the functions in api/. The public key only sees shows up to tonight, so this uses
 * the service role when it is set. That skips row-level security: name the columns, and leave out hidden shows.
 */
export function listingsClient(): SupabaseClient {
  const url = process.env.VITE_SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY!;
  return createClient(url, key, { auth: { persistSession: false }, global: { fetch: impatientFetch } });
}
