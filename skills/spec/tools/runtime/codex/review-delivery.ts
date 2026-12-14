import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { PAGE_SIZE } from "./decode";
import { managedAssignmentCommand } from "./managed-review-assignment";
import { ManagedReviewBinding } from "./managed-review-binding";
import type { Pickup } from "./pickup-state";
import type { ProbeRpc } from "./probe-rpc";
import { briefAssignment, assignmentCommand, assignmentOutput, assignmentPrompts, seatSelection, type Selection } from "./review-assignment";
import { history, requireEvidence } from "./review-history";

// One bounded, complete page must agree with thread/read. Never infer an
// absent user message from a preview, a truncated history or an agent echo.
export async function completeItems(rpc: ProbeRpc, threadId: string, turn: Awaited<ReturnType<typeof history>>[number]) {
  const page = await rpc.request("thread/items/list", { threadId, turnId: turn.id, sortDirection: "asc", limit: PAGE_SIZE });
  requireEvidence(page.ok && isRecord(page.value) && page.value.nextCursor === null && Array.isArray(page.value.data)
    && page.value.data.length <= PAGE_SIZE && page.value.data.length === turn.items.length
    && page.value.data.every((row, i) => isRecord(row) && row.turnId === turn.id && isDeepStrictEqual(row.item, turn.items[i])));
}

type Source = Pickup | ManagedReviewBinding;

async function activity(rpc: ProbeRpc, p: Pickup, child: string, completedOwner: boolean) {
  requireEvidence(p.successor && p.orientation);
  const turns = await history(rpc, p, p.successor, completedOwner ? "completed-owner" : "owner");
  requireEvidence(turns[0]?.id === p.orientation && (completedOwner || turns.at(-1)?.final === undefined));
  const events = turns.flatMap(turn => turn.items.filter(item => item.type === "subAgentActivity").map(item => ({ turn, item })));
  const matches = events.filter(({ item }) => item.agentThreadId === child);
  const [start, end] = matches;
  requireEvidence(matches.length === 2 && start && end && start.turn === end.turn
    && start.item.kind === "started" && end.item.kind === "completed"
    && typeof start.item.agentPath === "string" && start.item.agentPath === end.item.agentPath
    && start.item.agentPath.startsWith("/root/")
    && events.filter(({ item }) => item.agentPath === start.item.agentPath).length === 2);
  const seat = start.item.agentPath.slice("/root/".length);
  const ownerIndex = turns.indexOf(start.turn);
  requireEvidence(ownerIndex === 0 || (ownerIndex === 1 && !seat.startsWith("council_")));
  await completeItems(rpc, p.successor, start.turn);
  return { seat, ownerIndex, ownerTurn: start.turn.id, started: start.item.id, completed: end.item.id };
}

export function readAssignmentDelivery(rpc: ProbeRpc, review: Source, child: string, selection: Selection) {
  return deliveryEvidence(rpc, review, child, selection, review instanceof ManagedReviewBinding);
}

// Interim advice only. Final composition always replays the completed owner.
export async function readCouncilDelivery(rpc: ProbeRpc, binding: ManagedReviewBinding, child: string, selection: Selection) {
  const delivery = await deliveryEvidence(rpc, binding, child, selection, false);
  requireEvidence(!("gap" in delivery) && delivery.seat.startsWith("council_") && delivery.ownerIndex === 0);
  return delivery;
}

async function deliveryEvidence(rpc: ProbeRpc, review: Source, child: string, selection: Selection, completedOwner: boolean) {
  const managed = review instanceof ManagedReviewBinding;
  const p = managed ? review.scope.pickup : review;
  const source = await activity(rpc, p, child, completedOwner);
  const { seat } = source;
  const selected = seatSelection(seat, selection);
  const prompt = assignmentPrompts(p, selected).get(seat);
  requireEvidence(prompt);
  const [turn] = await history(rpc, p, child, "delivery");
  requireEvidence(turn && turn.status === "completed");
  await completeItems(rpc, child, turn);
  const { items, final } = turn;
  const index = items.findIndex(item => item.type !== "agentMessage" || item.phase !== "commentary");
  const command = items[index];
  const expected = managed ? managedAssignmentCommand(review, seat, selected, prompt) : assignmentCommand(p, seat, selected);
  const permitted = managed ? [expected] : [expected, briefAssignment(expected).command];
  requireEvidence(command && command.type === "commandExecution" && command.cwd === p.cwd
    && permitted.some(line => command.command === line || command.command === "/bin/zsh -c '" + line + "'")
    && (command.source === undefined || command.source === "agent" || command.source === "unifiedExecStartup")
    && command.status === "completed" && command.exitCode === 0
    && [command.truncated, command.outputTruncated, command.aggregatedOutputTruncated, command.isTruncated]
      .every(flag => flag === undefined || flag === false)
    && command.aggregatedOutput === assignmentOutput(p, seat, child, prompt));
  // Subsequent inspection is allowed, but never a second delivery.
  for (const item of items.slice(index + 1)) {
    if (item.type === "commandExecution") requireEvidence(typeof item.command === "string"
      && !item.command.includes("review-assignment.ts") && item.aggregatedOutput !== command.aggregatedOutput);
  }
  const evidence = { ...source, selected, turn: turn.id, first: items[0]!.id, commandId: command.id, command: command.command, prompt };
  if (final === undefined) return { ...evidence, gap: "idle" } as const;
  if (!final.trim()) return { ...evidence, gap: "empty", resultId: items.at(-1)!.id, text: final } as const;
  return { ...evidence, resultId: items.at(-1)!.id, text: final };
}

export type AssignmentDelivery = Awaited<ReturnType<typeof readAssignmentDelivery>>;

export async function readDelivery(rpc: ProbeRpc, review: Source, child: string, selection: Selection) {
  const delivery = await readAssignmentDelivery(rpc, review, child, selection);
  requireEvidence(!("gap" in delivery));
  return delivery;
}

export type Delivery = Awaited<ReturnType<typeof readDelivery>>;

export async function confirmDelivery(rpc: ProbeRpc, p: Source, child: string, prompt: string, delivery: AssignmentDelivery) {
  requireEvidence(prompt === delivery.prompt && isDeepStrictEqual(delivery, await readAssignmentDelivery(rpc, p, child, delivery.selected)));
}
