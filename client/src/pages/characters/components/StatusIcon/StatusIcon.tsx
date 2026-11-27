import { type CharacterStatus, characterStatusSchema } from "@creator/shared";

const MARKS: Record<CharacterStatus, string> = {
  [characterStatusSchema.enum.ready]: "M5 8.2l2 2 4-4.2",
  [characterStatusSchema.enum.pending]: "M8 4.5V8l2.5 1.5",
  [characterStatusSchema.enum.rejected]: "M8 5v3.5M8 11v.2",
  [characterStatusSchema.enum.failed]: "M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4",
};

/** A shape per status, so the state reads without telling colours apart. Takes the text colour. */
export function StatusIcon({ status }: { status: CharacterStatus }) {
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
      <path d={MARKS[status]} />
    </svg>
  );
}
