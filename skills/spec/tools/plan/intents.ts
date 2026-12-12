import { isDeepStrictEqual } from "node:util";
import type { Git } from "../core/git";
import { pushCommit } from "../publish/push-commit";
import { UNREADABLE, type IntentRun, type IntentRunners } from "../record/outbox";
import type { IntentPlanners } from "../record/overlay";
import { readTickIntent, tickPlan, type TickIntent } from "./ops/tick";
import { PLAN_INTENTS, planIntentRunner, type PlanCommand } from "./plan-intents";
import { FIELD_COMMAND, fieldPlan, readFieldIntent } from "./ops/field";
import { CARD_COMMAND, cardIntentPlan, readCardIntent } from "../cards/intents";

const PUSHED_COMMIT = /^([0-9a-f]{40}) on origin\/(\S+)/;

// Plan changes, phase state, spec fields and card edits need no network step of their own: overlay and flush run the same plan.
const PLAN_RUNNERS = {
  ...Object.fromEntries((Object.keys(PLAN_INTENTS) as PlanCommand[]).map((command) => [command, planIntentRunner(command)])),
  [FIELD_COMMAND]: (args: unknown) => {
    const intent = readFieldIntent(args);
    return intent && isDeepStrictEqual(intent, args) ? fieldPlan(intent) : UNREADABLE;
  },
  [CARD_COMMAND]: (args: unknown) => {
    const intent = readCardIntent(args);
    return intent && isDeepStrictEqual(intent, args) ? cardIntentPlan(intent) : UNREADABLE;
  },
};

// The pure plan of each queued intent: what reads lay over the record while it waits.
export const INTENT_PLANNERS: IntentPlanners = {
  ...PLAN_RUNNERS,
  tick: (args) => {
    const intent = readTickIntent(args);
    return intent && isDeepStrictEqual(intent, args) && (!intent.unpushed || PUSHED_COMMIT.test(intent.evidence)) ? tickPlan(intent) : UNREADABLE;
  },
};

// What a flush sends: a tick made offline pushes its commit first, so the record never names a commit
// origin doesn't have.
export function intentRunners(git: Git): IntentRunners {
  return {
    ...PLAN_RUNNERS,
    tick: (args) => {
      const intent = readTickIntent(args);
      if (!intent || !isDeepStrictEqual(intent, args)) return UNREADABLE;
      return intent.unpushed ? sendQueuedTick(git, intent) : tickPlan(intent);
    },
  };
}

function sendQueuedTick(git: Git, intent: TickIntent): IntentRun {
  const commit = PUSHED_COMMIT.exec(intent.evidence);
  if (!commit?.[1] || !commit[2]) return UNREADABLE;
  const pushed = pushCommit(git, commit[1], commit[2]);
  if (pushed.kind === "offline") return { offline: pushed.reason };
  if (pushed.kind === "gone") return () => ({ refused: pushed.reason });
  const { unpushed: _sent, ...sent } = intent;
  return tickPlan(sent);
}
