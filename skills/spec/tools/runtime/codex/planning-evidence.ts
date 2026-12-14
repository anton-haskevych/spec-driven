import { planningIntent } from "../../plan/planning-intent";
import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../core/result";
import type { SessionRef } from "../sessions";
import { matchesAnswer, readPlanningDecisions, validPlanningPrompts, type PlanningPrompt } from "./planning-decisions";
import type { ProbeRpc } from "./probe-rpc";

export type PlanningStep = "research" | "create" | "invite-review";

export interface PlanningScope {
  author: SessionRef;
  cwd: string;
  original: string;
  root: string;
  revision: string;
  spec: string;
}

interface Decision extends PlanningPrompt {
  userText: string;
}

export interface PlanningEvidence {
  scope: PlanningScope;
  decisions: readonly Decision[];
}

export function matchesPlanningStep(evidence: PlanningEvidence, scope: PlanningScope, step: PlanningStep): boolean {
  const { decisions } = evidence;
  return isDeepStrictEqual(scope, evidence.scope) && validPlanningPrompts(scope, decisions)
    && (step === "research" || planningIntent("research", decisions[0]!.userText, scope.spec) !== "research-only")
    && decisions.at(-1)?.step === step && decisions.every((d) => matchesAnswer(scope, d, d.userText));
}

export async function verifyPlanningTurns(rpc: ProbeRpc, evidence: PlanningEvidence): Promise<Result<true>> {
  const verified = await readPlanningDecisions(rpc, evidence.scope, evidence.decisions);
  if (!verified.ok) return verified;
  return isDeepStrictEqual(verified.value, evidence)
    ? { ok: true, value: true }
    : { ok: false, reason: "Planning approval changed. Preserve local work and confirm the current decision." };
}
