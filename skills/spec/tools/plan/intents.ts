import { isDeepStrictEqual } from "node:util";
import type { Git } from "../core/git";
import { pushCommit } from "../publish/push-commit";
import { loadSettings } from "../playbook/settings";
import { UNREADABLE, type IntentRun, type IntentRunners } from "../record/outbox";
import type { IntentPlanners } from "../record/overlay";
import { readTickIntent, tickPlan, type TickIntent, type TickSeen } from "./ops/tick";
import type { RecordPlan } from "../record/write";
import { PLAN_INTENTS, planIntentRunner, type PlanCommand } from "./plan-intents";
import { FIELD_COMMAND, fieldPlan, readFieldIntent } from "./ops/field";
import { CARD_COMMAND, cardIntentPlan, MANAGED_SOURCE, managedSourcePlan, readCardIntent, readManagedSource } from "../cards/intents";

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
  [MANAGED_SOURCE]: (args) => {
    const intent = readManagedSource(args);
    return intent ? managedSourcePlan(intent) : UNREADABLE;
  },
  tick: (args) => {
    const intent = readTickIntent(args);
    return intent && isDeepStrictEqual(intent, args) && (!intent.unpushed || PUSHED_COMMIT.test(intent.evidence)) ? tickPlan(intent) : UNREADABLE;
  },
};

export function managedCardRunners(git: Git, generation: string, dir: string): IntentRunners {
  return {
    ...intentRunners(git),
    [MANAGED_SOURCE]: (args, managed) => {
      const intent = managed && readManagedSource(args);
      if (!intent || intent.generation !== generation) return UNREADABLE;
      const settings = loadSettings(dir);
      return settings.docs === "main" && settings.board.record ? managedSourcePlan(intent) : UNREADABLE;
    },
  };
}

// What a flush sends: a tick made offline pushes its commit first, so the record never names a commit
// origin doesn't have.
export function intentRunners(git: Git): IntentRunners {
  return {
    ...PLAN_RUNNERS,
    tick: (args, managed) => {
      const intent = readTickIntent(args);
      if (!intent || !isDeepStrictEqual(intent, args)) return UNREADABLE;
      const plan = managed ? replayTick : tickPlan;
      return intent.unpushed ? sendQueuedTick(git, intent, plan) : plan(intent);
    },
  };
}

function replayTick(intent: TickIntent): RecordPlan {
  return (view) => {
    let seen: TickSeen | undefined;
    const result = tickPlan(intent, (outcome) => { seen = outcome; })(view);
    if (seen?.kind === "already") {
      const task = seen.task;
      if (!task.doneBySession || task.evidence !== intent.evidence || task.doneIn !== intent.tree || task.doneAt !== intent.at) {
        return { refused: "the recorded task completion differs from the queued change" };
      }
    }
    return result;
  };
}

function sendQueuedTick(git: Git, intent: TickIntent, plan: (tick: TickIntent) => RecordPlan): IntentRun {
  const commit = PUSHED_COMMIT.exec(intent.evidence);
  if (!commit?.[1] || !commit[2]) return UNREADABLE;
  const pushed = pushCommit(git, commit[1], commit[2]);
  if (pushed.kind === "offline") return { offline: pushed.reason };
  if (pushed.kind === "gone") return () => ({ refused: pushed.reason });
  const { unpushed: _sent, ...sent } = intent;
  return plan(sent);
}
