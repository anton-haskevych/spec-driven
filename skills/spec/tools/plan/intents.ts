import { isDeepStrictEqual } from "node:util";
import type { Planning } from "../record/changes-here";
import type { ChangePlanners } from "../record/next-group";
import { validateRecordDoc } from "./kinds";
import { pushedCommit, readTickIntent, tickPlan } from "./ops/tick";
import { phaseStatePlan } from "./ops/change";
import { noteEditOfOldVersions } from "./ops/phase-state";
import { PLAN_INTENTS, planIntentPlanner, readNoteIntent, type PlanCommand } from "./plan-intents";
import { FIELD_COMMAND, fieldPlan, readFieldIntent } from "./ops/field";
import { CARD_COMMAND, cardIntentPlan, readCardIntent } from "../cards/intents";

// How every saved change becomes a plan again, to show it and to send it.
export const changePlanners: ChangePlanners = {
  ...Object.fromEntries((Object.keys(PLAN_INTENTS) as PlanCommand[]).map((command) => [command, planIntentPlanner(command)])),
  [FIELD_COMMAND]: (args) => {
    const intent = readFieldIntent(args);
    return intent && isDeepStrictEqual(intent, args) ? fieldPlan(intent) : undefined;
  },
  [CARD_COMMAND]: (args) => {
    const intent = readCardIntent(args);
    return intent && isDeepStrictEqual(intent, args) ? cardIntentPlan(intent) : undefined;
  },
  tick: (args) => {
    const intent = readTickIntent(args);
    return intent && isDeepStrictEqual(intent, args) && (!intent.unpushed || pushedCommit(intent.evidence)) ? tickPlan(intent) : undefined;
  },
};

// For what versions before 2.109 may have written already. It proves what landed and permits nothing.
export const plannersOfOldVersions: ChangePlanners = {
  ...changePlanners,
  note: (args, actor) => {
    const intent = readNoteIntent(args);
    return intent && phaseStatePlan(intent.spec, "note", intent.phase, noteEditOfOldVersions(intent, actor));
  },
};

export const planning: Planning = { planners: changePlanners, validate: validateRecordDoc };
