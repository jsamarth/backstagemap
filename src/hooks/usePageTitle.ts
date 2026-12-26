import { useEffect } from "react";
import { HOME_TITLE } from "@api/_lib/seo";

/**
 * Names the browser tab, and puts the site's own title back when the page closes. `null` is the
 * homepage. `undefined` means still loading, which keeps the title the server wrote. A `whole`
 * title is used as it is; any other gets the site's name after it.
 */
export function usePageTitle(title: string | null | undefined, whole = false) {
  useEffect(() => {
    if (title === undefined) return;
    document.title = title === null ? HOME_TITLE : whole ? title : `${title} | BackstageMap`;
    return () => {
      document.title = HOME_TITLE;
    };
  }, [title, whole]);
}
