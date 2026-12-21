import { ExternalLink } from "lucide-react";
import { performerLinks, usePerformers } from "@/hooks/usePerformers";

/** "Listen" section on the event page: each confirmed performer with their music links. */
export function PerformerLinks({ eventId }: { eventId: string }) {
  const { data: performers } = usePerformers(eventId);
  if (!performers || performers.length === 0) return null;

  return (
    <section aria-label="Performers" className="space-y-3">
      <h3 className="text-xs font-body text-muted-foreground uppercase tracking-wider">Listen before you go</h3>
      <ul className="space-y-3">
        {performers.map((p) => (
          <li key={p.id} className="space-y-1.5">
            <div>
              <p className="font-display font-semibold text-sm">{p.name}</p>
              {p.description && (
                <p className="text-xs text-muted-foreground font-body first-letter:uppercase">{p.description}</p>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {performerLinks(p).map((l) => (
                <a
                  key={l.label}
                  href={l.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-accent/40 px-2.5 py-1 text-xs font-body hover:bg-accent transition-colors"
                >
                  {l.label}
                  <ExternalLink className="w-3 h-3 opacity-60" aria-hidden />
                </a>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
