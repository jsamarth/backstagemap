/** How far a show is, after its place. Nothing when that isn't known. */
export function MilesAway({ miles }: { miles?: number }) {
  if (miles === undefined || !Number.isFinite(miles)) return null;
  return <> · {miles < .1 ? "<0.1" : miles.toFixed(1)} mi away</>;
}
