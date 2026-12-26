// Links that open the site with filters and a night already chosen, such as the ones in our ads:
//   /week?styles=jam
//   /?night=tonight&styles=jazz,roots&prices=free&areas=Bushwick
// Values we don't know are ignored, so an old link still opens.

import { NEIGHBORHOODS } from "@api/_lib/neighborhoods";
import { STYLES, type Filters } from "@/lib/shows";

export interface LinkedView {
  filters: Filters;
  /** YYYY-MM-DD, or null for tonight. */
  night: string | null;
}

const AREAS = [...new Set(Object.values(NEIGHBORHOODS).flatMap((names) => Object.values(names)))];

/** What the address asks for, or null when it asks for nothing. */
export function readSiteLink(search: string): LinkedView | null {
  const params = new URLSearchParams(search);
  const known = <T extends string>(param: string, all: readonly T[]) => {
    const asked = (params.get(param) ?? "").toLowerCase().split(",").map((v) => v.trim());
    return all.filter((v) => asked.includes(v.toLowerCase()));
  };
  const filters: Filters = {
    styles: known("styles", STYLES.map((s) => s.key)),
    prices: known("prices", ["free", "paid"] as const),
    areas: known("areas", AREAS),
  };
  const night = /^\d{4}-\d{2}-\d{2}$/.exec(params.get("night") ?? "")?.[0] ?? null;
  const isEmpty = !night && Object.values(filters).every((list) => list.length === 0);
  return isEmpty ? null : { filters, night };
}
