import type { VercelRequest, VercelResponse } from "@vercel/node";

/**
 * The visitor's country as two letters, or nothing if Vercel can't tell. Which cookies need a yes
 * depends on it (see src/lib/consent.ts), and the pages themselves are cached for everyone.
 */
export default function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.status(200).send(String(req.headers["x-vercel-ip-country"] ?? ""));
}
