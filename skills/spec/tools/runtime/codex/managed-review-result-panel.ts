import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { terminalWord } from "../../launch/request";
import { sameSource } from "../identity";
import { firstMessage } from "./author-review-assignments";
import { inspectCandidate } from "./candidate";
import { nativeRoot } from "./decode";
import type { ConfirmedReviewer, ReviewResultScope } from "./managed-review-result";
import type { ManagedReviewBinding } from "./managed-review-binding";
import type { Pickup } from "./pickup-state";
import type { ProbeRpc } from "./probe-rpc";
import type { Selection } from "./review-assignment";
import { readDelivery, type Delivery } from "./review-delivery";
import { readDelegate, type Assignment, type Task } from "./review-entry-native";
import { reviewerKey } from "./review-evidence";
import { requireEvidence } from "./review-history";
import type { runReviewPanel } from "./review-panel";
import { reviewPrompts, type ReviewContext } from "./review-panel-prompts";
import { reviewerPrompt, verifyReviewerReceipts, type ReviewPanel } from "./reviewer-receipts";
import type { ReviewerReads } from "./reviewer-receipts-native";

export interface ManagedPanelReceipt {
  confirmation: ConfirmedReviewer;
  panel: ReviewPanel;
  result: Awaited<ReturnType<typeof runReviewPanel>>;
  reports: { role: string; text: string; delivery?: Delivery }[];
  projectCouncil?: string[];
  context: ReviewContext;
  draft: ReviewResultScope["artifact"];
}

type Replay = Selection & { reads: ReviewerReads; binding: ManagedReviewBinding };

export function managedReviewRpc(reads: ReviewerReads): ProbeRpc {
  return { close() {}, request(method, params) {
    if (!sameSource(reads.source, LOCAL_CODEX)
      || (method !== "thread/read" && method !== "thread/turns/list" && method !== "thread/items/list"))
      throw Error("Unexpected delegate read");
    return reads.request(method, params);
  } };
}

export async function managedDelegate({ reads, binding, ...selection }: Replay, task: Task, assignment: Assignment) {
  const rpc = managedReviewRpc(reads);
  if (!assignment) return { status: "missing" } as const;
  const { id, timedOut, delivery: prior } = assignment;
  const first = await firstMessage(rpc, id);
  requireEvidence(first !== undefined);
  if (typeof first === "string") {
    requireEvidence(first === task.message && prior === undefined);
    return readDelegate(rpc, binding.scope.pickup, task, { id, timedOut });
  }
  const delivery = await readDelivery(rpc, binding, id, selection);
  requireEvidence(!timedOut && delivery.seat === task.task_name && delivery.prompt === task.message
    && delivery.turn === first.turn && delivery.first === first.first && (!prior || isDeepStrictEqual(prior, delivery)));
  return { status: "reported", session: { source: LOCAL_CODEX, id }, turn: delivery.turn, text: delivery.text, delivery } as const;
}

export async function reviewRoot(pickup: Pickup, confirmation: ConfirmedReviewer, reads: ReviewerReads) {
  const { reviewer, invitation } = confirmation;
  const { installation } = invitation.scope.reviewer;
  const assets = inspectCandidate(pickup.root);
  if (!assets.ok || assets.value.root !== pickup.root || assets.value.version !== installation.version
    || assets.value.revision !== pickup.revision || !sameSource(reads.source, LOCAL_CODEX)) return;
  const root = await reads.request("thread/read", { threadId: reviewer.id, includeTurns: false });
  if (!root.ok || !isRecord(root.value) || !isRecord(root.value.thread) || !nativeRoot(root.value.thread)
    || root.value.thread.id !== reviewer.id || root.value.thread.cwd !== pickup.cwd
    || !isRecord(root.value.thread.status) || root.value.thread.status.type !== "idle") return;
  const turns = await reads.request("thread/turns/list", { threadId: reviewer.id, sortDirection: "asc", limit: 3 });
  if (!turns.ok || !isRecord(turns.value) || turns.value.nextCursor !== null || !Array.isArray(turns.value.data)
    || turns.value.data[0]?.id !== confirmation.firstTurn || turns.value.data.length > 3
    || turns.value.data.some(t => !isRecord(t) || t.status !== "completed")) return;
  return true;
}

export async function reportedReview(binding: ManagedReviewBinding, receipt: ManagedPanelReceipt,
  record: ReviewResultScope["artifact"], reads: ReviewerReads) {
  const { confirmation } = binding;
  const { pickup, author, owner: reviewer } = binding.scope;
  const { panel, result, draft } = receipt;
  const { seats, batches } = result;
  if (!await reviewRoot(pickup, confirmation, reads) || !isDeepStrictEqual(receipt.confirmation, confirmation)
    || !result.ok || !isDeepStrictEqual(draft, record) || receipt.reports.length !== seats.length
    || !isDeepStrictEqual(panel, { pickup, owner: reviewer, author, seats: panel.seats })) return;
  const prompts = reviewPrompts(pickup, receipt.projectCouncil);
  const specialists = prompts.specialists(receipt.context);
  const offset = prompts.council.length;
  if (panel.seats.length !== specialists.length || seats.length !== offset + specialists.length
    || !isDeepStrictEqual(batches.flatMap(b => b.requested.map(role => [b.stage, role])), seats.map(s => [s.stage, s.role]))
    || batches.some(b => !Number.isSafeInteger(b.slots) || !b.requested.length || b.requested.length > (b.slots ?? 0))) return;
  const used = new Set([author.id, pickup.outgoing, reviewer.id].map(reviewerKey));
  for (const seat of seats) {
    if (seat.status !== "reported" || !seat.id || !seat.turn || !terminalWord(seat.id) || !terminalWord(seat.turn)
      || seat.id === "-" || used.has(reviewerKey(seat.id))) return;
    used.add(reviewerKey(seat.id));
  }

  async function matchesReport(i: number, message: string) {
    const { role, id, turn } = seats[i]!;
    const task = { task_name: role.replaceAll("-", "_"), message, fork_turns: "none" } as const;
    const reply = await managedDelegate({ reads, binding, projectCouncil: receipt.projectCouncil, context: receipt.context }, task, { id: id! });
    return reply.status === "reported" && reply.turn === turn
      && isDeepStrictEqual(receipt.reports[i], { role, text: reply.text, ...(reply.delivery && { delivery: reply.delivery }) });
  }
  for (const [i, job] of prompts.council.entries()) {
    const row = seats[i]!;
    if (row.stage !== "council" || row.role !== job.role || row.lens !== job.lens || !await matchesReport(i, job.instructions)) return;
  }
  for (const [i, { seat, instructions }] of specialists.entries()) {
    const row = seats[offset + i]!;
    const selected = panel.seats[i]!;
    const delivery = receipt.reports[offset + i]?.delivery;
    const delegate = { session: { source: LOCAL_CODEX, id: row.id }, turn: row.turn, instructions, ...(delivery && { delivery }) };
    if (row.stage !== "specialists" || row.role !== seat.role || row.path !== seat.path
      || !isDeepStrictEqual(selected, { ...seat, delegate })) return;
  }
  const verified = await verifyReviewerReceipts(reads, panel, record, binding);
  if (!verified.ok || !isDeepStrictEqual(verified.value, result.value) || verified.value.some(outcome => "gap" in outcome)) return;
  for (const [i, { seat, instructions }] of specialists.entries()) {
    if (!await matchesReport(offset + i, reviewerPrompt(pickup, seat, instructions))) return;
  }
  return { seats, batches, specialists: verified.value };
}
