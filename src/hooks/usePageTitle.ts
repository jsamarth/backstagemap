import { useEffect } from "react";

const HOME_TITLE = "BackstageMap: Live Music in NYC";

/** Names the browser tab, and puts the site's own title back when the page closes. */
export function usePageTitle(title: string | null) {
  useEffect(() => {
    document.title = title ? `${title} | BackstageMap` : HOME_TITLE;
    return () => {
      document.title = HOME_TITLE;
    };
  }, [title]);
}
