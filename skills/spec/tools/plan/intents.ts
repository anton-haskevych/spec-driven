import { isDeepStrictEqual } from "node:util";
import type { Planning } from "../record/changes-here";
import type { ChangePlanners } from "../record/next-group";
import { validateRecordDoc } from "./kinds";
import { pushedCommit, readTickIntent, tickPlan } from "./ops/tick";
import { PLAN_INTENTS, planIntentPlanner, type PlanCommand } from "./plan-intents";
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

export const planning: Planning = { planners: changePlanners, validate: validateRecordDoc };
