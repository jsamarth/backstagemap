import { useLocation, useNavigate } from "react-router-dom";
import { Sheet, SheetButtons } from "@/components/sheets/Sheet";
import { useSite } from "@/hooks/useSite";
import { addDaysISO } from "@/lib/dates";
import { longDay } from "@/lib/eventFormat";
import { button } from "@/lib/ui";
import { cn } from "@/lib/utils";

export function DateSheet() {
  const { tonight, date, setDate, closeSheet } = useSite();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const nights = Array.from({ length: 28 }, (_, i) => addDaysISO(tonight, i));

  const pick = (night: string) => {
    if (night < tonight) return;
    setDate(night);
    closeSheet();
    if (pathname !== "/" && pathname !== "/tonight") navigate("/tonight");
  };

  return (
    <Sheet title="Pick a night" onClose={closeSheet}>
      <div className="grid grid-cols-7 gap-1">
        {nights.map((night) => (
          <button
            key={night}
            type="button"
            aria-label={longDay(night)}
            aria-pressed={night === date}
            onClick={() => pick(night)}
            className={cn("min-h-[50px] border text-center font-bold md:min-h-[60px]", night === date && "bg-accent text-accent-foreground")}
          >
            {longDay(night).slice(0, 3)}
            <br />
            {Number(night.slice(8))}
          </button>
        ))}
      </div>
      <label className="mt-5 grid gap-1.5 font-bold">
        Further ahead
        <input
          type="date"
          min={tonight}
          defaultValue={nights.includes(date) ? "" : date}
          onChange={(e) => /^20\d\d-/.test(e.target.value) && pick(e.target.value)}
          className="min-h-[52px] w-full border-[1.5px] border-foreground bg-background px-3.5 font-normal dark:[color-scheme:dark]"
        />
      </label>
      <SheetButtons>
        <button type="button" onClick={closeSheet} className={button()}>
          Close
        </button>
      </SheetButtons>
    </Sheet>
  );
}
