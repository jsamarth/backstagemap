import type { ReactNode } from "react";

/** The yellow marker. On show names it means the show is free. */
export function Highlight({ children }: { children: ReactNode }) {
  return <mark className="bg-accent box-decoration-clone px-[.2em] text-accent-foreground">{children}</mark>;
}
