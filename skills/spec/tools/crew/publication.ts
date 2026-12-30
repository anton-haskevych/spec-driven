import { cardDependency } from "../cards/delivery";
import { affectsSpec } from "../close/board";
import { parseJson } from "../core/json";
import { deliveryPlanners as planners, matchesTick } from "../plan/intents";
import { isPlainObject } from "../record/document";
import { validateRecordDoc } from "../plan/kinds";
import { findTask, pushedCommit, readTickIntent, type TickIntent } from "../plan/ops/tick";
import { pushGateOn } from "../plan/push-hold";
import { readWritablePlan, type JoinedPlan } from "../plan/state-source";
import { phaseCommandName } from "../record/change-words";
import type { DisplacedChange } from "../record/displaced";
import { deniedOn, nextGroup } from "../record/next-group";
import { replay } from "../record/replay";
import type { UnsentChange } from "../record/unsent";
import type { RecordView } from "../record/view";

export type PublicationHold = { action: "inspect" | "wait" | "read"; text: string };
type Pending = { kind: "blocked"; hold: PublicationHold }
  | { kind: "pending"; hold: PublicationHold; changes: UnsentChange[] }
  | { kind: "clear"; exempt: Set<string> };

const blocked = (text: string): Pending => ({ kind: "blocked", hold: { action: "inspect", text } });
const tickOf = (row: UnsentChange) => phaseCommandName(row.command) === "tick" ? readTickIntent(row.args) : undefined;
const errorOf = (row: UnsentChange) => row.problem ? " (" + row.problem + ")" : "";

export function publication(rows: readonly UnsentChange[], spec: string, view: RecordView): Pending {
  const relevant: UnsentChange[] = [];
  for (const row of rows) {
    const applies = affectsSpec(row, spec, view);
    if (applies === undefined) return blocked(`Can't identify the spec for board change #${row.id}${errorOf(row)}. Inspect record status.`);
    if (!applies) continue;
    if (deniedOn(row, view)) return blocked("Board change #" + row.id + " was denied" + errorOf(row) + ". Inspect record status.");
    const check = replay(row, planners);
    if (check.kind !== "ready") {
      const why = check.kind === "unknown" ? "unsupported " + row.command : check.reason;
      return blocked(`unpublished board change #${row.id}: ${why}${errorOf(row)}. Inspect record status.`);
    }
    relevant.push(row);
  }
  const exempt = releaseWaits(relevant, spec, view);
  const other = relevant.find(row => row.held && !exempt.has(row.marker));
  if (other) return blocked(`Board change #${other.id} is held${errorOf(other)}. Inspect record status before continuing.`);
  const changes = relevant.filter(row => !row.held);
  const first = changes[0];
  if (!first) return { kind: "clear", exempt };
  const tick = tickOf(first);
  const what = tick ? "task " + tick.task : first.command;
  const text = `unpublished board change #${first.id} (${what})${errorOf(first)}. It is sent by itself`;
  return { kind: "pending", changes, hold: { action: "wait", text } };
}

// Those that nobody can simply send, for whoever only looks.
export const stuckOn = (rows: readonly UnsentChange[], view: RecordView) => rows.filter(row => row.held || deniedOn(row, view));

function releaseWaits(rows: UnsentChange[], spec: string, view: RecordView) {
  const exempt = new Set<string>();
  if (!rows.some(row => row.held)) return exempt;
  const sealed = readWritablePlan(view, spec)?.spec.release?.sealed;
  if (!sealed) return exempt;
  const gate = pushGateOn(view);
  const group = nextGroup(view, rows, { planners, dependency: cardDependency, validate: validateRecordDoc, bring(row) {
    const tick = tickOf(row);
    const commit = tick?.unpushed && pushedCommit(tick.evidence);
    if (row.held && commit && commit.branch === sealed.branch && gate(commit.branch)) return { kind: "waits", reason: "sealed" };
    return { kind: "pushed" };
  } });
  const waits = new Set(group.wait.filter(w => w.behind === "board").map(w => w.id));
  for (const row of rows) if (row.held && waits.has(row.id)) exempt.add(row.marker);
  return exempt;
}

export function completionProblem(plan: JoinedPlan, expected: readonly UnsentChange[], displaced: readonly DisplacedChange[]): PublicationHold | undefined {
  const matches = (tick: TickIntent) => {
    const found = findTask(plan, tick.phase, tick.task);
    return found && matchesTick(found.task, tick);
  };
  for (const row of displaced) {
    if (phaseCommandName(row.command) !== "tick") continue;
    const args = parseJson(row.args);
    const tick = readTickIntent(args);
    if (!tick && isPlainObject(args) && args.spec === plan.spec.name)
      return { action: "inspect", text: "Unreadable completion for " + args.spec + ". Inspect the retained change in record status." };
    if (tick?.spec === plan.spec.name && !matches(tick)) return { action: "inspect",
      text: `Task ${tick.task} differs on the shared board (${row.reason}). Inspect record status and the retained worker commit before crediting it.` };
  }
  for (const row of expected) {
    const tick = tickOf(row);
    if (tick && !matches(tick)) return { action: "inspect",
      text: `Task ${tick.task} from board change #${row.id} is unconfirmed. Check record status, the assignment and the retained worker commit.` };
  }
}
