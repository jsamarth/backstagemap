import { cn } from "@/lib/utils";

/** Grey lines where shows will be. */
export function Skeleton({ shows = 4 }: { shows?: number }) {
  return (
    <div role="status" aria-label="Loading shows">
      {Array.from({ length: shows }, (_, i) => (
        <div key={i} className="border-t py-3">
          {["w-2/5", "w-full", "w-3/4"].map((width) => (
            <div key={width} className={cn("my-2.5 h-3.5 animate-pulse bg-soft motion-reduce:animate-none", width)} />
          ))}
        </div>
      ))}
    </div>
  );
}
