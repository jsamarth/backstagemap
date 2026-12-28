import { useEffect } from "react";
import { SignInButton } from "@/components/SignInButton";
import { useNightCounts } from "@/hooks/useShows";
import { useSite } from "@/hooks/useSite";
import { countShows, longDay, nightName } from "@/lib/eventFormat";
import { countSight } from "@/lib/humanVisits";
import { H2 } from "@/lib/ui";

type SignInPromptProps =
  /** Stands in for the shows of a night that needs an account. */
  | { night: string; title?: undefined }
  /** Follows a list that stops at tonight. */
  | { title: string; night?: undefined };

export function SignInPrompt({ night, title }: SignInPromptProps) {
  const { tonight } = useSite();
  const count = useNightCounts(!!night)?.[night ?? ""];
  useEffect(() => countSight("sign_in_needed"), [night]);

  return (
    <div className="grid max-w-[700px] gap-[18px]">
      <h2 className={H2}>{title ?? `Sign in to see ${nightName(night!, tonight).replace(/^Tomorrow$/, "tomorrow")}`}</h2>
      <p className="text-lg">
        {night && count ? `${countShows(count)} listed on ${longDay(night)}. ` : ""}
        Tonight is open to everyone. A free account opens every other night.
      </p>
      <SignInButton />
    </div>
  );
}
