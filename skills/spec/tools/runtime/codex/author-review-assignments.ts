import { isRecord } from "../../core/frontmatter";
import { sameSession, sameSource } from "../identity";
import type { RuntimeSession, SessionRef } from "../sessions";
import { ReviewCheck } from "./author-review-check";
import type { Pickup } from "./pickup-state";
import type { ProbeRpc } from "./probe-rpc";
import type { ReviewEntry } from "./review-entry";
import { assignmentPrompts } from "./review-assignment";
import { history, unloadedReport } from "./review-history";
import { readAssignmentDelivery } from "./review-delivery";

export type ResumeReview = Pick<ReviewEntry, "spec" | "slots" | "projectCouncil" | "council" | "synthesis"> & {
  // Replay the task names already attempted, including absent results. Never
  // silently send a replacement when a previously seen child is unloaded.
  attempted?: Record<string, "sent" | "timeout">;
};

export async function firstMessage(rpc: ProbeRpc, threadId: string, check = new ReviewCheck()) {
  check.stage = "assignment-turn";
  const page = await rpc.request("thread/turns/list", { threadId, sortDirection: "asc", limit: 1 });
  if (!page.ok || !isRecord(page.value) || !Array.isArray(page.value.data) || page.value.data.length !== 1) return;
  const [turn] = page.value.data;
  if (!isRecord(turn) || typeof turn.id !== "string") return;
  check.stage = "assignment-message";
  const first = await rpc.request("thread/items/list", { threadId, turnId: turn.id, sortDirection: "asc", limit: 1 });
  if (!first.ok || !isRecord(first.value) || !Array.isArray(first.value.data) || first.value.data.length !== 1) return;
  const [row] = first.value.data;
  if (!isRecord(row) || row.turnId !== turn.id || !isRecord(row.item)) return;
  if (row.item.type !== "userMessage") {
    if (turn.status === "completed" && page.value.nextCursor === null
      && (row.item.type === "commandExecution" || row.item.type === "agentMessage")) return { turn: turn.id, first: row.item.id };
    return;
  }
  const { content } = row.item;
  if (Array.isArray(content) && content.length === 1 && isRecord(content[0]) && content[0].type === "text"
    && typeof content[0].text === "string") {
    for (const spans of [content[0].textElements, content[0].text_elements]) {
      if (spans !== undefined && (!Array.isArray(spans) || spans.length)) return;
    }
    return content[0].text;
  }
}

// Match only direct children of the reserved reviewer. This is discovery,
// never credit. review-entry checks the entire assignment and native report.
export async function reviewAssignments(rpc: ProbeRpc, pickup: Pickup, owner: SessionRef,
  sessions: readonly RuntimeSession[], step: ResumeReview, check = new ReviewCheck()): Promise<ReviewEntry["assignments"] | undefined> {
  check.stage = "assignment-selection";
  const assignments: ReviewEntry["assignments"] = {};
  const attempted = Object.entries(step.attempted ?? {});
  const children = sessions.filter(s => s.parent && sameSession(s.parent, owner)
    && sameSource(s.ref.source, owner.source) && s.cwd === pickup.cwd);
  if (!attempted.length && !children.length) return assignments;
  if (!pickup.orientation) return;
  const selection = { projectCouncil: step.projectCouncil, context: step.council?.context };
  const expected = assignmentPrompts(pickup, selection);
  check.stage = "assignment-replay";
  for (const [name, outcome] of attempted) {
    if (!expected.has(name) || (outcome !== "sent" && outcome !== "timeout")) return;
    assignments[name] = null;
  }
  check.stage = "assignment-count";
  const ids = new Set(children.map(child => child.ref.id));
  if (ids.size !== children.length) return;
  const loaded = new Set(ids);
  if (attempted.some(([, outcome]) => outcome === "sent") && attempted.length > ids.size) {
    // Only discover previously requested seats. The command, native parent,
    // exact turn and report are all checked again before any credit.
    try {
      // Without a readable parent the absent seat must stay missing. Keep
      // any timeouts that were independently identified in the live list.
      const turns = await history(rpc, pickup, owner.id, "owner").catch(() => []);
      for (const { items } of turns) for (const item of items) {
        if (item.type !== "subAgentActivity" || item.kind !== "completed" || typeof item.agentPath !== "string") continue;
        const match = attempted.some(([name, outcome]) => outcome === "sent" && item.agentPath === "/root/" + name);
        const threadId = item.agentThreadId;
        if (!match || typeof threadId !== "string" || !threadId.trim() || ids.has(threadId)) continue;
        const old = await rpc.request("thread/read", { threadId, includeTurns: false }).catch(() => undefined);
        if (old?.ok && isRecord(old.value) && isRecord(old.value.thread)
          && unloadedReport(old.value.thread, threadId, pickup)) ids.add(threadId);
      }
    } catch { return; }
  }
  if (ids.size > expected.size) return;
  for (const id of ids) {
    const message = await firstMessage(rpc, id, check);
    if (message === undefined || (!loaded.has(id) && typeof message === "string")) return;
    check.stage = "assignment-prompt";
    let delivery;
    if (typeof message !== "string") {
      check.stage = "assignment-delivery";
      try { delivery = await readAssignmentDelivery(rpc, pickup, id, selection); }
      catch { return; }
      const afterDecision = !delivery.seat.startsWith("council_") && !!step.council?.questions.length;
      if (delivery.ownerIndex !== (afterDecision ? 1 : 0)) return;
      if (delivery.turn !== message.turn || delivery.first !== message.first || delivery.prompt !== expected.get(delivery.seat)) return;
    }
    const name = delivery?.seat ?? [...expected].find(([, prompt]) => prompt === message)?.[0];
    if (!name) return;
    if (assignments[name] !== null) {
      check.stage = assignments[name] === undefined ? "assignment-replay" : "assignment-duplicate";
      return;
    }
    const timedOut = step.attempted?.[name] === "timeout";
    if (delivery && timedOut) return;
    assignments[name] = { id, ...(delivery && { delivery }), ...(timedOut && { timedOut: true }) };
  }
  return assignments;
}
