import type { ChangePlanners } from "./next-group";
import { planSaved, type Validate } from "./plan-writes";
import type { SavedChange } from "./unsent";
import { replay } from "./replay";
import { viewWith, type RecordView } from "./view";

// What people see: what the remote confirmed, with this computer's own changes on top in order. One that no longer fits
// is left out, and its person hears about it when it is sent.
export function withUnsent<T extends SavedChange>(confirmed: RecordView, unsent: readonly T[], planners: ChangePlanners, validate: Validate, applied?: (change: T) => void): RecordView {
  return unsent.reduce((visible, change) => {
    const checked = replay(change, planners);
    const planned = checked.kind === "ready" && checked.plan(visible);
    const written = planned && "ops" in planned ? planSaved(change, visible, planned.ops, validate) : undefined;
    if (written?.kind !== "planned" || !written.changes.length) return visible;
    applied?.(change);
    return viewWith(visible, written.changes);
  }, confirmed);
}
