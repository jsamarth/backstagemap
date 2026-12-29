import { Eye, Lock } from "lucide-react";
import { useAccount } from "@/hooks/useAccount";
import { useSite } from "@/hooks/useSite";
import { gateVariant } from "@/lib/gateExperiment";
import { SIGN_IN_ON } from "@/lib/account";
import { addDaysISO } from "@/lib/dates";
import { shortDay } from "@/lib/eventFormat";
import { cn } from "@/lib/utils";

/** Tonight and the six nights after it, then a calendar for anything later. */
export function DayStrip({ className }: { className?: string }) {
  const { tonight, date, setDate, openSheet } = useSite();
  const account = useAccount();
  const isLimited = SIGN_IN_ON && account === null;
  const nights = Array.from({ length: 7 }, (_, i) => addDaysISO(tonight, i));
  const later = !nights.includes(date);
  const preview = gateVariant() === "preview";
  const cell = (on: boolean) =>
    cn(
      "min-h-[52px] flex-none whitespace-nowrap border-r px-3.5 font-bold last:border-r-0",
      on && "bg-accent text-accent-foreground",
    );

  return (
    <nav aria-label="Choose a night" className={cn("no-scrollbar flex overflow-x-auto border", className)}>
      {nights.map((night) => (
        <button key={night} type="button" aria-pressed={night === date} onClick={() => setDate(night)} className={cell(night === date)}>
          {night === tonight ? "Tonight" : shortDay(night)}
          {isLimited && night > tonight && (preview
            ? <Eye className="ml-1.5 inline size-3.5 align-[-1px]" role="img" aria-label="Preview available" />
            : <Lock className="ml-1.5 inline size-3.5 align-[-1px]" role="img" aria-label="Needs an account" />)}
        </button>
      ))}
      <button type="button" aria-pressed={later} onClick={() => openSheet({ name: "date" })} className={cell(later)}>
        {later ? shortDay(date) : "Later"}
      </button>
    </nav>
  );
}
