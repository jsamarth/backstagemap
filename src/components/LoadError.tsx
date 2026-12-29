import { useEffect } from "react";
import { reportError } from "@/lib/browserErrors";
import { countSight } from "@/lib/humanVisits";
import { button, H2 } from "@/lib/ui";

export function LoadError({ onRetry }: { onRetry: () => void }) {
  useEffect(() => {
    countSight("load_error");
    // Without a connection it isn't the site that broke.
    if (navigator.onLine) reportError("The shows didn't load");
  }, []);
  return (
    <div role="alert" className="grid max-w-[700px] gap-[18px] px-4 pb-16 pt-8 md:px-7 md:pb-20 md:pt-12">
      <h2 className={H2}>We couldn't load the shows</h2>
      <p className="text-lg">This is on our side, or you're offline. It doesn't mean nothing is on.</p>
      <div className="flex">
        <button type="button" onClick={onRetry} className={button("solid", "flex-none")}>
          Try again
        </button>
      </div>
    </div>
  );
}
