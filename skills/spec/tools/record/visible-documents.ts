import type { SourceRef } from "../runtime/sessions";
import type { Intent, IntentRunner, OutboxEntry } from "./outbox";
import { replayProblem } from "./intent-actor";
import { planWrites, type Validate } from "./plan-writes";
import { viewWith, type RecordView } from "./view";
import type { RecordPlan } from "./write";

export type IntentPlanners = Readonly<Record<string, IntentRunner<RecordPlan>>>;

export type UnsentChange = Intent & Partial<Pick<OutboxEntry, "attempt" | "refused" | "blocked">>;

interface Reading {
  validate: Validate;
  sources?: readonly SourceRef[];
  // Whether a change whose push got no answer is in the confirmed documents already. Planning it again there could do it
  // twice. Without it, or when nobody can tell, the change shows, because a tick must never look undone.
  landed?(change: UnsentChange): boolean;
}

// What people see: what the remote confirmed, with this clone's unsent changes planned on top in order. One that no
// longer plans (closed meanwhile, no planner in this version) is left out, not guessed at.
export function visibleDocuments(confirmed: RecordView, unsent: readonly UnsentChange[], planners: IntentPlanners, { validate, sources, landed = () => false }: Reading): RecordView {
  let visible = confirmed;
  for (const change of unsent) {
    if (change.blocked !== undefined || change.refused !== undefined || replayProblem(change, sources) || !Object.hasOwn(planners, change.command)) continue;
    if (change.attempt && landed(change)) continue;
    const planned = planners[change.command]?.(change.args, false, change.actor)(visible);
    if (!planned || !("ops" in planned)) continue;
    const written = planWrites(visible, planned.ops, validate);
    if (written.kind === "planned") visible = viewWith(visible, written.changes);
  }
  return visible;
}
