import { NEIGHBORHOODS } from "@api/_lib/neighborhoods";

const KNOWN = new Map(
  Object.entries(NEIGHBORHOODS).flatMap(([borough, names]) =>
    Object.entries(names).map(([key, name]) => [key, { name, borough }] as const),
  ),
);

/**
 * The name shown for a stored neighborhood key. Keys that share a name, such as "bushwick_(west)"
 * and "bushwick_(east)", are one area on the site.
 */
export function areaName(key: string): string {
  return (
    KNOWN.get(key)?.name ??
    key
      .replace(/_?\([^)]*\)/g, "")
      .split("_")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ")
  );
}

export function boroughOf(key: string | null): string | null {
  return key ? (KNOWN.get(key)?.borough ?? null) : null;
}
