// Signing in with Google, and who is signed in.
//
// The visitor goes to Google and comes back to /signed-in with a one-time code. api/google.ts trades it
// for proof of who they are, and Supabase makes the session from that. Google's page then says
// backstagemap.com, where Supabase's own sign-in would show its long project address.

import type { Session } from "@supabase/supabase-js";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { analyticsRule, startAllowed } from "@/lib/consent";
import { countSight, dayAnalytics, filterAnalytics, screenAnalytics, setAnalyticsAuthState, type Sight } from "@/lib/humanVisits";
import type { Filters, TimeOfDay } from "@/lib/shows";
import type { SortKey } from "@/lib/sorting";

export interface Account {
  id: string;
  email: string;
}

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const IS_SAMPLE = !!import.meta.env.VITE_SAMPLE_DATA;
/** Until there is a Google client, nobody can sign in and every night stays open. */
export const SIGN_IN_ON = IS_SAMPLE || !!CLIENT_ID;

// ── Who is signed in ─────────────────────────────────────────────────────────

/** Where Supabase keeps the session. */
const SESSION_KEY = `sb-${new URL(import.meta.env.VITE_SUPABASE_URL).hostname.split(".")[0]}-auth-token`;
const SAMPLE_KEY = "backstagemap_sample_account";
const SAMPLE_ACCOUNT: Account = { id: "sample", email: "you@example.com" };

let account: Account | null | undefined = SIGN_IN_ON && localStorage.getItem(SESSION_KEY) ? undefined : null;
if (IS_SAMPLE && sessionStorage.getItem(SAMPLE_KEY)) account = SAMPLE_ACCOUNT;
setAnalyticsAuthState(account ? "signed_in" : account === null ? "guest" : "unknown");
let isFinishing = false;
const listeners = new Set<() => void>();

export const currentAccount = () => account;
export function onAccountChange(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const accountOf = ({ user }: Session): Account => ({ id: user.id, email: user.email ?? "" });

function setAccount(next: Account | null) {
  // The session is renewed every hour, which changes nothing on the page.
  if (next?.id === account?.id && next?.email === account?.email && account !== undefined) return;
  account = next;
  setAnalyticsAuthState(next ? "signed_in" : "guest");
  listeners.forEach((tell) => tell());
}

if (SIGN_IN_ON && !IS_SAMPLE) {
  supabase.auth.onAuthStateChange((_event, session) => {
    if (session) setAccount(accountOf(session));
    else if (!isFinishing) setAccount(null);
  });
}

// ── Signing in ───────────────────────────────────────────────────────────────

/** What the visitor was looking at, so signing in doesn't lose their place. */
interface Place {
  path: string;
  date: string;
  filters: Filters;
  time?: TimeOfDay | null;
  /** Left out for distance, because their location is never saved. */
  sort?: SortKey | null;
  searchQuery?: string;
}
interface Attempt extends Place {
  state: string;
  startedAt?: number;
  verifier: string;
  nonce: string;
}

const ATTEMPT_KEY = "backstagemap_sign_in";
const returnAddress = () => `${window.location.origin}/signed-in`;

const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const sha256 = async (text: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Leaves for Google. */
export async function startSignIn(place: Place) {
  if (IS_SAMPLE) {
    sessionStorage.setItem(SAMPLE_KEY, "1");
    setAccount(SAMPLE_ACCOUNT);
    return;
  }
  const attempt: Attempt = { ...place, state: random(), startedAt: Date.now(), verifier: random(), nonce: random() };
  sessionStorage.setItem(ATTEMPT_KEY, JSON.stringify(attempt));
  const ask = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: returnAddress(),
    response_type: "code",
    // Not "profile": we have no use for names and pictures.
    scope: "openid email",
    state: attempt.state,
    code_challenge: base64url(await sha256(attempt.verifier)),
    code_challenge_method: "S256",
    // Supabase hashes the plain one and compares.
    nonce: hex(await sha256(attempt.nonce)),
    prompt: "select_account",
  });
  window.location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${ask}`);
}

/** The night and filters from before the trip to Google, on the page load that comes back from it. */
export let cameBackWith: Pick<Place, "date" | "filters" | "time" | "sort" | "searchQuery"> | null = null;

function takeAttempt(): Attempt | null {
  try {
    const attempt = JSON.parse(sessionStorage.getItem(ATTEMPT_KEY) ?? "null");
    sessionStorage.removeItem(ATTEMPT_KEY);
    return attempt;
  } catch {
    return null;
  }
}

/** Waits for the page's own start of Google Analytics, because the visitor has only just come back to the site. */
const countOutcome = (outcome: Sight, attempt: Attempt) => void analyticsRule().then((rule) => {
  startAllowed(rule);
  countSight(outcome, { ...screenAnalytics(attempt.path.split("?")[0]), ...dayAnalytics(attempt.date), ...filterAnalytics(attempt.filters) });
});

/** Call once as the app loads. On the way back from Google it returns to the page the visitor left, signed in. */
export async function finishSignIn() {
  if (window.location.pathname !== "/signed-in") return;
  const answer = new URLSearchParams(window.location.search);
  const attempt = takeAttempt();
  window.history.replaceState(null, "", attempt?.path ?? "/");
  if (!attempt) return;
  cameBackWith = attempt;
  // They changed their mind on Google's page.
  if (answer.get("error") === "access_denied") { countOutcome("sign_in_cancelled", attempt); return; }

  isFinishing = true;
  account = undefined;
  setAnalyticsAuthState("unknown");
  try {
    const code = answer.get("code");
    if (!code || answer.get("state") !== attempt.state) throw new Error("Not the answer to this sign-in");
    const res = await fetch("/api/google", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, verifier: attempt.verifier, redirect: returnAddress() }),
    });
    if (!res.ok) throw new Error(`Google sign-in: ${res.status}`);
    const { token } = await res.json();
    const { error, data } = await supabase.auth.signInWithIdToken({ provider: "google", token, nonce: attempt.nonce });
    if (error) throw error;
    countOutcome("finish_sign_in", attempt);
    // Supabase doesn't return an explicit new-account flag for this call. Count only a user record
    // created during the current OAuth attempt; the auth table remains the authoritative signup count.
    const created = Date.parse(data.user?.created_at ?? "");
    if (attempt.startedAt && created >= attempt.startedAt && created <= Date.now()) countOutcome("account_created", attempt);
    toast({ title: "You're signed in", description: "Every coming night is open, and your saved shows follow you." });
  } catch (err) {
    console.error(err);
    const { data } = await supabase.auth.getSession();
    setAccount(data.session && accountOf(data.session));
    countOutcome("sign_in_failed", attempt);
    toast({ title: "Sign-in didn't work", description: "Please try again.", variant: "destructive" });
  } finally {
    isFinishing = false;
  }
}

// ── Signing out ──────────────────────────────────────────────────────────────

/** Signs out on this device only. */
export async function signOut() {
  if (IS_SAMPLE) {
    sessionStorage.removeItem(SAMPLE_KEY);
    setAccount(null);
    return;
  }
  await supabase.auth.signOut({ scope: "local" });
}

/** Deletes the account for good. Throws when it couldn't. */
export async function deleteAccount() {
  if (!IS_SAMPLE) {
    const { data } = await supabase.auth.getSession();
    const res = await fetch("/api/account", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` },
    });
    // 401 means it is already gone.
    if (!res.ok && res.status !== 401) throw new Error(`Deleting the account: ${res.status}`);
  }
  await signOut();
}
