import type { VercelRequest, VercelResponse } from "@vercel/node";
import { tokenOf } from "./_lib/accounts.js";
import { serviceClient } from "./_lib/supabase.js";

/** DELETE /api/account: deletes the account of the visitor who asks, and everything stored with it. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const answer = (status: number, body: object) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(status).send(JSON.stringify(body));
  };
  if (req.method !== "DELETE") return answer(405, { error: "Only DELETE" });
  const token = tokenOf(req);
  if (!token) return answer(401, { error: "Sign in first" });
  try {
    const { auth } = serviceClient();
    // Asks the database rather than trusting the token alone, because this can't be undone.
    const { data, error } = await auth.getUser(token);
    if (error?.name === "AuthRetryableFetchError") throw error;
    if (error || !data.user) return answer(401, { error: "Sign in first" });
    const deleted = await auth.admin.deleteUser(data.user.id);
    if (deleted.error) throw deleted.error;
    return answer(200, { deleted: true });
  } catch (err) {
    console.error("[account] delete failed", err);
    return answer(503, { error: "The account wasn't deleted" });
  }
}
