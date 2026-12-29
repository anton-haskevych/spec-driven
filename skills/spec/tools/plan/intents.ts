import { cardIntentPlan } from "../cards/intent-plan";
import { isDeepStrictEqual } from "node:util";
import { sameSource } from "../runtime/identity";
import { CLAUDE_CODE_SOURCE, sameActor, type SessionActor } from "../sessions/session-doc";
import type { Planning } from "../record/changes-here";
import type { ChangePlanners } from "../record/next-group";
import { validateRecordDoc } from "./kinds";
import { pushedCommit, readTickIntent, tickPlan, type TickIntent } from "./ops/tick";
import { phaseStatePlan } from "./ops/change";
import { noteEditOfOldVersions } from "./ops/phase-state";
import { PLAN_INTENTS, planIntentPlanner, readNoteIntent, type PlanCommand } from "./plan-intents";
import { EXPLICIT_STATUS, FIELD_COMMAND, fieldPlan, readFieldIntent } from "./ops/field";
import { CARD_COMMAND, CARD_WORK_COMMAND, readCardIntent } from "../cards/intents";

function savedTick(args: unknown, actor?: SessionActor) {
  const intent = readTickIntent(args);
  if (!intent || !isDeepStrictEqual(intent, args) || (intent.unpushed && !pushedCommit(intent.evidence))) return;
  if (intent.actor) return actor && sameActor(actor, intent.actor) ? intent : undefined;
  // Only a legacy Claude tick can identify its writer by a bare session.
  if (actor && (!sameSource(actor.ref.source, CLAUDE_CODE_SOURCE) || actor.ref.id !== intent.session)) return;
  return intent;
}

export function deliveredTick(args: unknown, actor?: SessionActor) {
  const intent = savedTick(args, actor);
  return intent && deliveredPlan(intent);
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

// How every saved change becomes a plan again, to show it and to send it.
export const changePlanners: ChangePlanners = {
  ...Object.fromEntries((Object.keys(PLAN_INTENTS) as PlanCommand[]).map((command) => [command, planIntentPlanner(command)])),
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
