import { useEffect } from "react";
import { SignInButton } from "@/components/SignInButton";
import { useSite } from "@/hooks/useSite";
import { countShows, longDay, nightName } from "@/lib/eventFormat";
import { countSight, dayAnalytics, filterAnalytics } from "@/lib/humanVisits";
import { H2 } from "@/lib/ui";

interface SignInPromptProps {
  night?: string;
  title?: string;
  /** Full result count for the same selected filters, if known. */
  count?: number;
  /** Number of real preview shows actually visible. */
  shown?: number;
}

export function SignInPrompt({ night, title, count, shown }: SignInPromptProps) {
  const { tonight, filters } = useSite();
  useEffect(() => {
    const details = { ...dayAnalytics(night ?? tonight), ...filterAnalytics(filters), result_count: count, preview_shown: shown };
    countSight("sign_in_needed", details);
    countSight("gate_exposure", details);
  }, [night, tonight, filters, count, shown]);
  const day = night && nightName(night, tonight).replace(/^Tomorrow$/, "tomorrow");
  const heading = title ?? (shown === undefined ? `Sign in to see ${day}` : `Unlock the full lineup for ${day}`);

  return (
    <div className="grid max-w-[700px] gap-[18px]">
      <h2 className={H2}>{heading}</h2>
      <p className="text-lg">
        {night && count !== undefined && `${countShows(count)} matching on ${longDay(night)}. `}
        A free account opens the full calendar, saves shows across devices, and gives you picks for the whole week.
      </p>
      <SignInButton />
    </div>
  );
}
