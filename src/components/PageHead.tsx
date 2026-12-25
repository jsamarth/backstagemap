import type { ReactNode } from "react";
import { H1 } from "@/lib/ui";

interface PageHeadProps {
  title: ReactNode;
  lead?: ReactNode;
  children?: ReactNode;
}

export function PageHead({ title, lead, children }: PageHeadProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6 px-4 pb-4 pt-[18px] max-md:block md:px-7 md:pb-[22px] md:pt-6">
      <div>
        <h1 className={H1}>{title}</h1>
        {lead && <p className="mt-3 max-w-[680px] text-[17px] md:text-lg">{lead}</p>}
      </div>
      {children}
    </div>
  );
}
