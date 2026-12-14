import { isDeepStrictEqual } from "node:util";
import { reviewReceipts, type PublishedReview } from "./published-review";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import type { Pickup } from "./pickup-state";
import { decisionReceipts, matchesAnswer, validPlanningPrompts, type PlanningPrompt } from "./planning-decisions";
import type { PlanningEvidence } from "./planning-evidence";
import type { ProbeRpc } from "./probe-rpc";
import type { ReviewBridgePorts } from "./review-bridge";
import { confirmDelivery, type AssignmentDelivery } from "./review-delivery";
import type { ReviewTurn } from "./review-entry-decisions";
import { history, requireEvidence } from "./review-history";

// Active-author checks require a busy author. The independent successor must
// instead observe the completed invitation in the now idle author's history.
export async function approvedPlan(rpc: ProbeRpc, p: Pickup, prompts: PlanningPrompt[], published?: PublishedReview, legacy = false): Promise<PlanningEvidence> {
  const { cwd, original, root, revision, spec } = p;
  const scope = { cwd, original, root, revision, spec, author: { id: p.outgoing, source: LOCAL_CODEX } };
  requireEvidence(validPlanningPrompts(scope, prompts) && prompts[2]?.subject === p.head);
  const turns = await history(rpc, p, p.outgoing, "author");
  const decisions = prompts.map(prompt => {
    const after = turns.find(row => row.id === prompt.turn);
    requireEvidence(after && matchesAnswer(scope, prompt, after.input));
    return { ...prompt, userText: after.input };
  });
  if (p.publishedPlan) requireEvidence(published && published.plan.publish === p.publishedPlan
    && isDeepStrictEqual(published.plan.evidence, { scope, decisions }));
  const receipts = published ? reviewReceipts(published, turns.at(-1)!.id, legacy) : decisionReceipts({ scope, decisions });
  requireEvidence(turns.length === receipts.length + 1);
  for (const [i, receipt] of receipts.entries()) {
    const after = turns[i + 1]!;
    requireEvidence(turns[i]!.id === receipt.questionTurn && turns[i]!.final === receipt.question
      && after.status === "completed" && after.id === receipt.turn && after.input === receipt.reply);
  }
  return { scope, decisions };
}

export async function reviewerTurns(rpc: ProbeRpc, p: Pickup): Promise<ReviewTurn[]> {
  requireEvidence(p.successor && p.orientation);
  const turns = await history(rpc, p, p.successor, "owner");
  requireEvidence(turns[0]?.id === p.orientation && turns.at(-1)?.final === undefined);
  return turns.map(({ items, ...turn }) => turn);
}

export type Assignment = { id: string; timedOut?: true; delivery?: AssignmentDelivery } | null;
export type Task = Parameters<ReviewBridgePorts["delegate"]>[0];

export async function readDelegate(rpc: ProbeRpc, p: Pickup, task: Task, assignment: Assignment):
Promise<Awaited<ReturnType<ReviewBridgePorts["delegate"]>>> {
  if (assignment === null) return { status: "missing" };
  const { id, timedOut, delivery } = assignment;
  if (delivery) {
    requireEvidence(!timedOut && delivery.seat === task.task_name);
    await confirmDelivery(rpc, p, id, task.message, delivery);
    const ref = { session: { source: LOCAL_CODEX, id }, turn: delivery.turn };
    if ("gap" in delivery) return { ...ref, status: delivery.gap };
    return { ...ref, status: "reported", text: delivery.text, delivery };
  }
  const [turn] = await history(rpc, p, id, "delegate");
  requireEvidence(turn && turn.input === task.message);
  const ref = { session: { source: LOCAL_CODEX, id }, turn: turn.id };
  if (timedOut) {
    requireEvidence(["interrupted", "inProgress"].includes(turn.status) && turn.final === undefined);
    return { ...ref, status: "timeout" };
  }
  if (turn.status === "failed" || turn.status === "interrupted") return { ...ref, status: "failed" };
  requireEvidence(turn.status === "completed");
  if (turn.final === undefined) return { ...ref, status: "idle" };
  if (!turn.final.trim()) return { ...ref, status: "empty" };
  return { ...ref, status: "reported", text: turn.final };
}
