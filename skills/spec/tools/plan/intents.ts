import { cardIntentPlan } from "../cards/intent-plan";
import { isDeepStrictEqual } from "node:util";
import { sameSource } from "../runtime/identity";
import { CLAUDE_CODE_SOURCE, sameActor, type SessionActor } from "../sessions/session-doc";
import type { Planning } from "../record/changes-here";
import type { ChangeKindName } from "../record/change-kinds";
import type { ChangePlanners } from "../record/next-group";
import { validateRecordDoc } from "./kinds";
import type { Task } from "./docs/phase-doc";
import type { RecordPlan } from "../record/write";
import { pushedCommit, readTickIntent, tickPlan, type TickIntent } from "./ops/tick";
import { phaseStatePlan } from "./ops/change";
import { noteEditOfOldVersions } from "./ops/phase-state";
import { PLAN_INTENTS, planIntentPlanner, readNoteIntent, type PlanCommand } from "./plan-intents";
import { EXPLICIT_STATUS, FIELD_COMMAND, fieldPlan, readFieldIntent } from "./ops/field";
import { deliveredNewPlan, readNewPlan, shownNewPlan } from "./saved-new-plan";
import { readRevision, savedRevisionPlan } from "./revision/saved-revision";
import { readRegistration, registrationPlan } from "../sessions/registration";
import { CARD_COMMAND, CARD_WORK_COMMAND, readCardIntent } from "../cards/intents";

function savedTick(args: unknown, actor?: SessionActor) {
  const intent = readTickIntent(args);
  if (!intent || !isDeepStrictEqual(intent, args) || (intent.unpushed && !pushedCommit(intent.evidence))) return;
  if (intent.actor) return actor && sameActor(actor, intent.actor) ? intent : undefined;
  // Only a legacy Claude tick can identify its writer by a bare session.
  if (actor && (!sameSource(actor.ref.source, CLAUDE_CODE_SOURCE) || actor.ref.id !== intent.session)) return;
  return intent;
}

export function matchesTick(task: Task, tick: TickIntent): boolean {
  return task.done && !task.unpushed && task.evidence === tick.evidence && (tick.text === undefined || tick.text === task.text);
}

function deliveredTick(args: unknown, actor?: SessionActor): RecordPlan | undefined {
  const intent = savedTick(args, actor);
  if (!intent) return;
  const { unpushed: _pending, ...sent } = intent;
  return view => {
    let conflict = false;
    const result = tickPlan(sent, seen => {
      if (seen.kind === "already") conflict = !matchesTick(seen.task, intent);
    })(view);
    return conflict ? { refused: `Task ${intent.task} has different published evidence`, final: true } : result;
  };
}

function deliveredPlan({ unpushed: _pending, ...sent }: TickIntent) {
  return tickPlan(sent);
}

function queuedTick(args: unknown, actor?: SessionActor) {
  const intent = savedTick(args, actor);
  return intent && tickPlan(intent);
}

function queuedCard(args: unknown) {
  const intent = readCardIntent(args);
  return intent && isDeepStrictEqual(intent, args) ? cardIntentPlan(intent) : undefined;
}

type Planner = ChangePlanners[string];
// One for each row of `CHANGE_KINDS`. A kind without a planner would be tried again for ever.
type PlannerOfEveryKind = Record<ChangeKindName, Planner>;

const planCommandPlanners = Object.fromEntries((Object.keys(PLAN_INTENTS) as PlanCommand[]).map((command) => [command, planIntentPlanner(command)])) as Record<PlanCommand, Planner>;

// How every saved change becomes a plan again, to show it and to send it.
export const changePlanners: PlannerOfEveryKind = {
  ...planCommandPlanners,
  newPlan: (args) => { const saved = readNewPlan(args); return saved && shownNewPlan(saved); },
  session: (args, actor) => { const saved = readRegistration(args); return saved && actor && registrationPlan(saved, actor); },
  revise: (args) => { const revision = readRevision(args); return revision && savedRevisionPlan(revision); },
  reviseCovered: (args) => { const revision = readRevision(args); return revision?.requested && savedRevisionPlan(revision); },
  [EXPLICIT_STATUS]: (args) => {
    const intent = readFieldIntent(args);
    return intent?.key === "status" && isDeepStrictEqual(intent, args) ? fieldPlan(intent) : undefined;
  },
  [FIELD_COMMAND]: (args) => {
    const intent = readFieldIntent(args);
    return intent && isDeepStrictEqual(intent, args) ? fieldPlan(intent, FIELD_COMMAND) : undefined;
  },
  [CARD_COMMAND]: queuedCard,
  [CARD_WORK_COMMAND]: queuedCard,
  tick: queuedTick,
  tickWork: queuedTick,
};

export const deliveryPlanners: PlannerOfEveryKind = { ...changePlanners, tick: deliveredTick, tickWork: deliveredTick,
  newPlan: (args) => { const saved = readNewPlan(args); return saved && deliveredNewPlan(saved); } };

// For what versions before 2.109 may have written already. It proves what landed and permits nothing.
export const plannersOfOldVersions: ChangePlanners = {
  ...changePlanners,
  tick: (args) => {
    const tick = readTickIntent(args);
    return tick && isDeepStrictEqual(tick, args) ? deliveredPlan(tick) : undefined;
  },
  note: (args, actor) => {
    const intent = readNoteIntent(args);
    return intent && phaseStatePlan(intent.spec, "note", intent.phase, noteEditOfOldVersions(intent, actor));
  },
};

export const planning: Planning = { planners: changePlanners, validate: validateRecordDoc };
