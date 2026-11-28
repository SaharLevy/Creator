/**
 * A ring with a mark inside, one mark per status, so a state reads without
 * telling colours apart. `mark` is an SVG path on a 16×16 grid. Takes the
 * text colour.
 */
export function StatusMark({ mark }: { mark: string }) {
  return (
    <svg
      aria-hidden="true"
      width="15"
      height="15"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="8" cy="8" r="6.5" />
      <path d={mark} />
    </svg>
  );
}
