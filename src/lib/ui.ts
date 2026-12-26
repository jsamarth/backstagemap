// Class lists shared by links and buttons that look the same.
import { cn } from "@/lib/utils";

/** Large headings: heavy and narrow. */
export const H1 = "text-balance text-[clamp(44px,6.4vw,92px)] font-extrabold leading-[.9] tracking-[-.02em] stretch-tight";
export const H2 = "text-[34px] font-extrabold leading-none stretch-tight";
export const LINK = "font-bold underline underline-offset-[3px]";

export const button = (kind: "solid" | "outline" = "outline", className?: string) =>
  cn(
    "inline-flex min-h-[52px] items-center justify-center gap-2 whitespace-nowrap border-[1.5px] border-foreground px-[22px] font-bold max-md:flex-auto",
    kind === "solid" && "bg-foreground text-background",
    className,
  );

/** Small choices inside sheets and pages. */
export const option = (on: boolean) =>
  cn("min-h-11 border px-3.5 text-left", on && "bg-accent font-bold text-accent-foreground");

/** Choices on the black strip. */
export const barChip = (on: boolean) =>
  cn("min-h-11 flex-none whitespace-nowrap px-3.5", on && "bg-accent font-bold text-accent-foreground");
