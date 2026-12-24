import type { ChangePlanners } from "./next-group";
import { planWrites, type Validate } from "./plan-writes";
import type { SavedChange } from "./unsent";
import { viewWith, type RecordView } from "./view";

// What people see: what the remote confirmed, with this computer's own changes on top in order. One that no longer fits
// is left out, and its person hears about it when it is sent.
export function withUnsent(confirmed: RecordView, unsent: readonly SavedChange[], planners: ChangePlanners, validate: Validate): RecordView {
  return unsent.reduce((visible, { command, args, actor }) => {
    const planned = planners[command]?.(args, actor)?.(visible);
    const written = planned && "ops" in planned ? planWrites(visible, planned.ops, validate) : undefined;
    return written?.kind === "planned" ? viewWith(visible, written.changes) : visible;
  }, confirmed);
}
