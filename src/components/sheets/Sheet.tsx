import * as Dialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

interface SheetProps {
  title: string;
  /** Read out with the title. Only needed when the sheet opens with a paragraph. */
  lead?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

/** A framed box over the page. On phones it rises from the bottom edge. */
export function Sheet({ title, lead, onClose, children }: SheetProps) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content
          {...(lead ? {} : { "aria-describedby": undefined })}
          className="no-scrollbar fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto border-t-4 border-foreground bg-background px-4 pb-[calc(26px+env(safe-area-inset-bottom,0px))] pt-6 focus:outline-none md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:w-[min(560px,92vw)] md:-translate-x-1/2 md:-translate-y-1/2 md:border-2 md:p-[30px]"
        >
          <Dialog.Title className="pb-3 pr-12 text-[34px] font-extrabold leading-none stretch-tight md:text-[40px]">{title}</Dialog.Title>
          {lead && <Dialog.Description className="pb-4 text-[17px] leading-[1.5]">{lead}</Dialog.Description>}
          {children}
          {/* Last, so opening the sheet still starts at its first choice. */}
          <Dialog.Close aria-label={`Close ${title}`} className="absolute right-2 top-4 grid size-11 place-items-center md:right-5 md:top-6">
            <X aria-hidden className="size-6" />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** `stick` keeps the buttons in view while a long sheet scrolls behind them. */
export function SheetButtons({ stick, children }: { stick?: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        "flex flex-wrap gap-2 pt-6",
        stick &&
          "sticky bottom-[calc(-26px-env(safe-area-inset-bottom,0px))] -mx-4 mt-6 border-t bg-background px-4 pb-[calc(16px+env(safe-area-inset-bottom,0px))] pt-4 md:-bottom-[30px] md:-mx-[30px] md:px-[30px]",
      )}
    >
      {children}
    </div>
  );
}
