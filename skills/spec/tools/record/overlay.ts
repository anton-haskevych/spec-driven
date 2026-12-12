import type { SourceRef } from "../runtime/sessions";
import type { Intent, IntentRunner } from "./outbox";
import { replayProblem } from "./intent-actor";
import { planWrites, type Validate } from "./plan-writes";
import { viewWith, type RecordView } from "./view";
import type { RecordPlan } from "./write";

export type IntentPlanners = Readonly<Record<string, IntentRunner<RecordPlan>>>;

// What this clone has queued, laid over the record in order, so its reads show a queued tick as done. An
// intent that no longer plans (closed meanwhile, no planner in this version) is left out, not guessed at.
export function overlayIntents(view: RecordView, intents: readonly Intent[], planners: IntentPlanners, options: Validate | { validate: Validate; sources?: readonly SourceRef[] }): RecordView {
  const { validate, sources } = typeof options === "function" ? { validate: options } : options;
  let current = view;
  for (const intent of intents) {
    // An unconfirmed push may already be in this tip. Only sync can check its ancestry.
    if ("attempt" in intent || "blocked" in intent || "refused" in intent || replayProblem(intent, sources) || !Object.hasOwn(planners, intent.command)) continue;
    const planner = planners[intent.command];
    const planned = planner?.(intent.args, false, intent.actor)(current);
    if (!planned || !("ops" in planned)) continue;
    const written = planWrites(current, planned.ops, validate);
    if (written.kind !== "planned") continue;
    current = viewWith(current, written.changes);
  }
  return current;
}
