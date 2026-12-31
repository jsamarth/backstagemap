import { shareCode } from "@api/_lib/shareLinks";
import { showPath } from "@/lib/utils";

// Short links are opened by api/seo.ts, which `bun run dev` and previews with made-up shows don't have.
const HAS_SHORT_LINKS = import.meta.env.PROD && !import.meta.env.VITE_SAMPLE_DATA;

/** The address to share for a show, such as https://backstagemap.com/s/k3j9x2ab. */
export function shareUrl(show: { id: string; event_name: string }): string {
  const { origin } = window.location;
  // The site's address without "www." leads to the one with it.
  return HAS_SHORT_LINKS ? `${origin.replace("://www.", "://")}/s/${shareCode(show.id)}` : `${origin}${showPath(show)}`;
}

export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

/**
 * Opens the phone's share sheet (Messages, WhatsApp, Instagram and so on) where the
 * browser supports it, and falls back to copying the link. It shares the link alone, because
 * apps paste any title or text sent with it after the link.
 */
export async function shareOrCopy(url: string, nav: Navigator = navigator): Promise<ShareResult> {
  if (typeof nav.share === "function" && (!nav.canShare || nav.canShare({ url }))) {
    try {
      await nav.share({ url });
      return "shared";
    } catch (err) {
      if ((err as DOMException)?.name === "AbortError") return "cancelled";
      // Fall through to copying, for example when sharing is blocked in an iframe.
    }
  }
  try {
    await nav.clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}
