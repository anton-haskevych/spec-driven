import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../../../core/frontmatter";
import { fullCommit } from "../../../../core/commit";
import { completedFooter } from "../../../../crew/crew-line";
import { sameWorker, type WorkerHandle } from "../../../../crew/worker-ownership";
import { sameSession, sameSource } from "../../../../runtime/identity";
import type { RuntimeSession } from "../../../../runtime/sessions";
import { ownerOf } from "../../../../workspaces/owner";
import { spawnParent } from "../../../../runtime/codex/decode";
import { descendants, workerActions, type WorkerHistory } from "../../../../runtime/codex/worker-activity";
import { drainedCommands, type GroupScope } from "./worker-group-proof";
import { directReview, helperActivity, reviewHistory, type HelperActivity } from "./helper-activity";
import { workerHelper } from "./worker-helper";
import { workerToken } from "../../../../runtime/codex/worker-pages";

type Row = Record<string, unknown>;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function spawned(handle: WorkerHandle, actions: readonly Row[]) {
  const summary = workerActions({ id: handle.session.id, cwd: handle.reservation.cwd }, actions);
  const activity = helperActivity(actions.toReversed());
  if (!summary || !summary.commands || !activity) return;
  const ids = new Set(activity.keys());
  for (const action of actions) {
    if (action.type === "commandExecution" || action.type === "plan" || action.type === "fileChange") continue;
    if (action.type === "subAgentActivity") {
      if (action.kind !== "started" && action.kind !== "completed") return;
      continue;
    }
    if (action.type !== "collabAgentToolCall" || !Array.isArray(action.receiverThreadIds)) return;
    const [id] = action.receiverThreadIds;
    if (action.tool === "spawnAgent") {
      if (!workerToken(id) || ids.has(id)) return;
      ids.add(id);
    } else if (action.tool !== "wait" || !action.receiverThreadIds.every(id => summary.helpers.has(id))) return;
  }
  // Independent recon plus the minimum three council reports.
  if (ids.size >= 4 && isDeepStrictEqual(ids, summary.helpers)) return { ids: [...ids].sort(), activity };
}

async function report(read: WorkerHistory, threadId: string, signal: AbortSignal, binding?: { activity: HelperActivity; turn: string }, unloadedAt?: number) {
  const turns = await read({ method: "thread/turns/list", threadId, limit: 2, sortDirection: "desc" }, signal);
  if (!turns.ok || !isRecord(turns.value) || turns.value.nextCursor !== null
    || !Array.isArray(turns.value.data) || turns.value.data.length !== 1) return;
  const [turn] = turns.value.data;
  if (!isRecord(turn) || !workerToken(turn.id) || turn.status !== "completed" || turn.error != null) return;
  const items = await read({ method: "thread/items/list", threadId, turnId: turn.id, limit: 100, sortDirection: "desc" }, signal);
  if (!items.ok || !isRecord(items.value) || items.value.nextCursor !== null || !Array.isArray(items.value.data)
    || items.value.data.length < (binding ? 1 : 2) || items.value.data.length > 100) return;
  const history: Row[] = [];
  for (const row of items.value.data) {
    if (!isRecord(row) || row.turnId !== turn.id || !isRecord(row.item) || !workerToken(row.item.id)) return;
    history.push(row.item);
  }
  if (binding) {
    if (turn.rootTurnId !== binding.turn || turn.id === binding.turn || !reviewHistory(history.toReversed())) return;
    if (unloadedAt !== undefined) {
      if (turn.completedAt !== unloadedAt) return;
      const fresh = await read({ method: "thread/turns/list", threadId, limit: 2, sortDirection: "desc" }, signal);
      if (!fresh.ok || !isDeepStrictEqual(fresh.value, turns.value)) return;
    }
    return digest([turn.id, binding, history]);
  }
  const final = history[0]!, input = history.at(-1)!;
  if (new Set(history.map(i => i.id)).size !== history.length || final.type !== "agentMessage"
    || final.phase !== "final_answer" || typeof final.text !== "string" || !final.text.trim()
    || input.type !== "userMessage" || !Array.isArray(input.content) || !input.content.length
    || !history.slice(1, -1).every(i => i.type === "reasoning" || (i.type === "agentMessage" && i.phase === "commentary"))) return;
  return digest([turn.id, history]);
}

async function inspectHelper(read: WorkerHistory, listed: Row, handle: WorkerHandle,
  { archived, signal, activity }: { archived: boolean; signal: AbortSignal; activity?: HelperActivity }) {
  const threadId = listed.id, root = handle.session.id;
  if (!workerToken(threadId)) return;
  const cold = isDeepStrictEqual(listed.status, { type: "notLoaded" });
  const persisted = cold && !!activity && listed.sessionId === threadId;
  if (cold) {
    if (!archived && !persisted) return;
    if (persisted && !Number.isSafeInteger(listed.updatedAt)) return;
  } else if (archived || !isDeepStrictEqual(listed.status, { type: "idle" })) return;
  // List projects stored thread IDs and may omit the fork and analytics
  // labels. A loaded read additionally exposes the runtime session ID.
  const ancestry = spawnParent(listed, threadId);
  if (!ancestry.ok || ancestry.value !== root || listed.ephemeral !== false
    || (listed.sessionId !== root && (!activity || listed.sessionId !== threadId))) return;
  const metadata = async () => {
    const response = await read({ method: "thread/read", threadId, includeTurns: false }, signal);
    const row = response.ok && isRecord(response.value) && response.value.thread;
    if (!isRecord(row) || row.id !== threadId || row.cwd !== handle.reservation.cwd || row.ephemeral !== false
      || row.sessionId !== (persisted ? threadId : root) || row.attachedToThreadId != null || !Number.isSafeInteger(row.createdAt)
      || (row.forkedFromId !== null && row.forkedFromId !== root)
      || (listed.forkedFromId !== null && listed.forkedFromId !== row.forkedFromId)) return;
    const parent = spawnParent(row, threadId);
    if (!parent.ok || parent.value !== root || (activity && !directReview(activity, row, root))) return;
    for (const key of ["source", "parentThreadId", "createdAt", "updatedAt", "cwd", "status"])
      if (!isDeepStrictEqual(row[key], listed[key])) return;
    return digest([row.id, row.source, root, row.forkedFromId, row.createdAt, row.updatedAt, row.cwd]);
  };
  const initial = await metadata();
  if (!initial) return;
  const history = await report(read, threadId, signal, activity && { activity, turn: handle.turn },
    persisted ? Number(listed.updatedAt) : undefined);
  if (!cold) {
    const terminals = await read({ method: "thread/backgroundTerminals/list", threadId, limit: 1 }, signal);
    if (!terminals.ok || !isRecord(terminals.value) || terminals.value.nextCursor !== null
      || !Array.isArray(terminals.value.data) || terminals.value.data.length) return;
  }
  if (history && await metadata() === initial && !signal.aborted) return [initial, history];
}

export async function helperReports(handle: WorkerHandle, actions: readonly Row[], read: WorkerHistory,
  { archived, signal }: { archived: boolean; signal: AbortSignal }) {
  const proof = spawned(handle, actions);
  if (!proof) return;
  const { ids, activity } = proof;
  const rows = await descendants(read, handle.session.id, signal, archived);
  if (rows.size !== ids.length) return;
  const helpers = [];
  const unloaded = [];
  for (const id of ids) {
    const row = rows.get(id);
    const helper = row && await inspectHelper(read, row, handle, { archived, signal, activity: activity.get(id) });
    if (!helper) return;
    if (!archived && isRecord(row?.status) && row.status.type === "notLoaded") unloaded.push(id);
    helpers.push(helper);
  }
  return { ids, helpers, unloaded, digest: digest(helpers) };
}

// Called only after drainedCommands has verified the stamp, final command,
// process exit and complete sequence. A summary cannot supply its own footer.
export function handoffReport(output: string, head: string, footer: string, answer: string) {
  const [stamp, ...body] = output.trimEnd().split("\n");
  const report = body.join("\n");
  if (!stamp || !/^Crew command [a-f0-9]{64}$/.test(stamp) || !fullCommit(head)
    || report !== "Committed " + head + "\n" + footer + "\nHanded off." || completedFooter(report) !== footer) return;
  const lines = answer.trimEnd().split(/\r?\n/).map(line => line.trim());
  const fence = /^(\x60{3,}|~{3,})(?:\w+)?$/;
  const close = lines.at(-1);
  if (close && /^(?:\x60{3,}|~{3,})$/.test(close)) {
    lines.pop();
    const opening = lines.findLastIndex(line => fence.test(line));
    if (opening < 0 || fence.exec(lines[opening]!)?.[1] !== close) return;
    lines.splice(opening, 1);
  }
  if (lines.some(line => fence.test(line))) return;
  const echoed = lines.join("\n");
  if (completedFooter(echoed) !== footer || (echoed.match(/\bCrew:/g) ?? []).length !== 1) return;
  if (/\b(?:not handed off|handoff (?:failed|pending|blocked|refused)|claim still held)\b/i.test(echoed)) return;
  const commits = lines.filter(line => /^Committed\b/.test(line));
  const stamps = lines.filter(line => /^Crew command\b/.test(line));
  if (commits.length > 1 || commits.some(line => line !== "Committed " + head)
    || stamps.length > 1 || stamps.some(line => line !== stamp)) return;
  return report;
}

export class WorkerGroupCoverage {
  private pin?: { ids: string[]; digest: string; handoff: string };
  private acknowledged = false;
  private unloaded = new Set<string>();
  constructor(private readonly scope: GroupScope, private readonly publication?: { head: string; footer?: string }) {}

  report(answer: string, footer: string) {
    if (this.pin && this.publication?.footer === footer)
      return handoffReport(this.pin.handoff, this.publication.head, footer, answer);
  }

  async inspect(actions: readonly Row[], read: WorkerHistory, signal: AbortSignal, archived = false) {
    if (this.acknowledged !== archived || (archived && !this.pin) || signal.aborted) return;
    const { handle } = this.scope;
    const reports = await helperReports(handle, actions, read, { archived, signal });
    if (!reports) return;
    const { ids, helpers } = reports;
    const groups = drainedCommands({ ...this.scope, reports: reports.digest }, actions);
    if (signal.aborted || !groups) return;
    if (groups === "present") return groups;
    const next = { ids, handoff: groups.handoff, digest: digest([groups, helpers, actions]) };
    this.pin ??= next;
    if (!isDeepStrictEqual(next, this.pin)) return;
    this.unloaded = new Set(reports.unloaded);
    return next;
  }

  acknowledge() { this.acknowledged = true; }
  archived() { return this.acknowledged; }

  roster(handle: WorkerHandle, sessions: readonly RuntimeSession[], trees: readonly string[], archived: boolean) {
    if (!this.pin || !sameWorker(handle, this.scope.handle)) return false;
    const { session, reservation: { cwd } } = handle;
    const expected = new Set([session.id, ...this.pin.ids]);
    for (const row of sessions) {
      const own = sameSource(row.ref.source, session.source) && expected.has(row.ref.id);
      if (!own && ownerOf(row.cwd, trees) !== cwd && (!row.parent || !sameSession(row.parent, session))) continue;
      if (!own || archived || this.unloaded.has(row.ref.id) || row.status !== "idle" || row.attention || row.continuation || row.cwd !== cwd
        || (sameSession(row.ref, session) ? !!row.parent : !workerHelper(row, session, cwd))) return false;
      expected.delete(row.ref.id);
    }
    return archived || isDeepStrictEqual(expected, this.unloaded);
  }
}
