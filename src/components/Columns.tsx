import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Seven columns side by side on computers, one after another on phones. */
export function Columns({ children }: { children: ReactNode }) {
  return (
    <div className="no-scrollbar md:grid md:auto-cols-[minmax(190px,1fr)] md:grid-flow-col md:overflow-x-auto">{children}</div>
  );
}

interface ColumnProps {
  id?: string;
  big: string | number;
  small: string | number;
  /** Slightly smaller type, for days rather than hours. */
  compact?: boolean;
  children: ReactNode;
}

export function Column({ id, big, small, compact, children }: ColumnProps) {
  return (
    <section
      id={id}
      className="px-4 pb-5 max-md:grid max-md:grid-cols-[78px_minmax(0,1fr)] max-md:border-t-4 md:border-r md:px-3.5 md:pb-10 md:first:pl-7 md:last:border-r-0 md:last:pr-7"
    >
      <h2
        className={cn(
          // On phones the hour or day stays in view while its shows scroll past, just under the black strip.
          "pt-3 font-extrabold stretch-narrow max-md:sticky max-md:top-[calc(var(--top)+6.25rem)] max-md:self-start md:flex md:items-baseline md:gap-1.5 md:pb-1.5 md:pt-3.5",
          compact ? "text-[42px] md:text-[clamp(44px,4.6vw,68px)]" : "text-[62px] md:text-[clamp(58px,6.8vw,100px)]",
          // Last, because a font size resets it.
          "leading-none md:leading-none",
        )}
      >
        {big}
        <span className="text-[15px] stretch-normal max-md:block md:text-lg"> {small}</span>
      </h2>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
