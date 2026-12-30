import { kindOf, type ChangeKindName } from "../record/change-kinds";
import type { Saving } from "../record/unsent";
import { writeRecord, type RecordPlan, type StoreWrite } from "../record/write";
import { withStamp } from "../sessions/stamp";
import { validateRecordDoc } from "./kinds";
import { saveRecordChange, type RecordWorld, type RecordWrite } from "./record-send";

export type SavedOrBegun = RecordWrite | StoreWrite;

// Saves a change that can be the first thing on a project's board. There is nothing to save that one on, so it waits for the
// remote, once per project. `delivered`: how it is written then. Undefined: this repository has no origin.
export async function saveOrBegin(world: RecordWorld, command: ChangeKindName, args: unknown, { shown, delivered }: { shown: RecordPlan; delivered: RecordPlan }, saving?: Saving): Promise<SavedOrBegun | undefined> {
  const written = await saveRecordChange(world, command, args, shown, saving);
  if (written?.kind !== "refused" || !written.noBoard || !world.port) return written;
  return writeRecord(world.port, withStamp(delivered, world.sessionFacts, world.now), { validate: validateRecordDoc, maxOps: kindOf(command)?.mostOps });
}
