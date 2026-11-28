import { type CharacterStatus, characterStatusSchema } from "@creator/shared";
import { StatusMark } from "../../../../common/StatusMark/StatusMark";

const MARKS: Record<CharacterStatus, string> = {
  [characterStatusSchema.enum.ready]: "M5 8.2l2 2 4-4.2",
  [characterStatusSchema.enum.pending]: "M8 4.5V8l2.5 1.5",
  [characterStatusSchema.enum.rejected]: "M8 5v3.5M8 11v.2",
  [characterStatusSchema.enum.failed]: "M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4",
};

export function StatusIcon({ status }: { status: CharacterStatus }) {
  return <StatusMark mark={MARKS[status]} />;
}
