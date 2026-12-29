import type { GateVariant } from "@api/_lib/previewShows";

const KEY = "backstagemap_gate_variant";

/** Preview-first is the default everywhere, including sample previews. When explicitly enabled,
 * randomly assign on this device, persist it through navigation/auth, and compare the full cohorts. */
export function gateVariant(): GateVariant {
  if (import.meta.env.VITE_SAMPLE_DATA || import.meta.env.VITE_GATE_EXPERIMENT !== "1") return "preview";
  try {
    const existing = localStorage.getItem(KEY);
    if (existing === "control" || existing === "preview") return existing;
    const variant = crypto.getRandomValues(new Uint8Array(1))[0] < 128 ? "control" : "preview";
    localStorage.setItem(KEY, variant);
    return variant;
  } catch {
    return "preview";
  }
}
