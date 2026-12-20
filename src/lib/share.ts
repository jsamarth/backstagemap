export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

export interface ShareData {
  title: string;
  text?: string;
  url: string;
}

/**
 * Opens the phone's share sheet (Messages, WhatsApp, Instagram and so on) where the
 * browser supports it, and falls back to copying the link.
 */
export async function shareOrCopy(data: ShareData, nav: Navigator = navigator): Promise<ShareResult> {
  if (typeof nav.share === "function" && (!nav.canShare || nav.canShare(data))) {
    try {
      await nav.share(data);
      return "shared";
    } catch (err) {
      if ((err as DOMException)?.name === "AbortError") return "cancelled";
      // Fall through to copying, for example when sharing is blocked in an iframe.
    }
  }
  try {
    await nav.clipboard.writeText(data.url);
    return "copied";
  } catch {
    return "failed";
  }
}
