interface JumpRowProps {
  /** Said by screen readers, such as "Jump to a day". */
  label: string;
  /** The id of each part of the page, and its name. */
  jumps: { id: string; label: string }[];
}

/** The second line of the black strip on phones, where a night or a week is one long column. */
export function JumpRow({ label, jumps }: JumpRowProps) {
  if (jumps.length < 2) return null;
  return (
    <div role="group" aria-label={label} className="grid auto-cols-fr grid-flow-col pr-4 md:hidden">
      {jumps.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          onClick={() => document.getElementById(id)?.scrollIntoView({ block: "start" })}
          className="min-h-11 text-center text-xl font-extrabold stretch-tight"
        >
          {label}
        </button>
      ))}
    </div>
  );
}
