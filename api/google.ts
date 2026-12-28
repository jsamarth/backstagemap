import type { VercelRequest, VercelResponse } from "@vercel/node";

/**
 * POST /api/google: the last step of signing in with Google. Trades the one-time code Google sent the
 * browser for proof of who the visitor is, which Supabase then checks. It needs our secret, so it can't
 * happen in the browser. Nothing is stored here.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const answer = (status: number, body: object) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(status).send(JSON.stringify(body));
  };
  const client_id = process.env.VITE_GOOGLE_CLIENT_ID;
  const client_secret = process.env.GOOGLE_CLIENT_SECRET;
  if (!client_id || !client_secret) return answer(503, { error: "Sign-in isn't set up" });
  const { code, verifier, redirect } = (req.body ?? {}) as Record<string, unknown>;
  if (req.method !== "POST" || ![code, verifier, redirect].every((v) => typeof v === "string" && v.length < 2000)) {
    return answer(400, { error: "code, verifier and redirect are needed" });
  }

  try {
    const google = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: code as string,
        code_verifier: verifier as string,
        // Google only accepts the address the sign-in started with, and only ones registered for our client.
        redirect_uri: redirect as string,
        client_id,
        client_secret,
      }),
    });
    const body = (await google.json()) as { id_token?: string; error?: string };
    if (google.ok && body.id_token) return answer(200, { token: body.id_token });
    console.error("[google] refused", google.status, body.error);
    return answer(400, { error: "Google didn't accept the sign-in" });
  } catch (err) {
    console.error("[google] unreachable", err);
    return answer(502, { error: "Google didn't answer" });
  }
}
