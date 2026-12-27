import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { createClient, type Session } from "@supabase/supabase-js";
import { localSupabase } from "./localSupabase";

/** A new visitor's session on the local test copy, made without Google. */
export async function newSession(): Promise<Session> {
  const { url, anonKey, serviceRoleKey } = localSupabase();
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const email = `test-${randomUUID()}@example.com`;
  const password = randomUUID();
  const made = await createClient(url, serviceRoleKey, options).auth.admin.createUser({ email, password, email_confirm: true });
  if (made.error) throw made.error;
  const { data, error } = await createClient(url, anonKey, options).auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.session!;
}

/** Makes the page start as someone who signed in earlier, once. Signing out later holds. */
export async function signIn(page: Page, change: Partial<Session> = {}): Promise<Session> {
  const session = await newSession();
  await page.addInitScript((s) => {
    if (sessionStorage.getItem("test_signed_in")) return;
    sessionStorage.setItem("test_signed_in", "1");
    localStorage.setItem("sb-127-auth-token", s);
  }, JSON.stringify({ ...session, ...change }));
  return session;
}
