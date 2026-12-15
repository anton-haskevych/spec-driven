import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../../../core/frontmatter";
import type { WorkerHandle } from "../../../../crew/worker-ownership";
import { terminalWord } from "../../../../launch/request";
import { GENERATION } from "../../../../runtime/writer-contract";

type Item = Record<string, unknown>;

export function trialCommand(item: Item, handle: WorkerHandle, command: string) {
  return item.type === "commandExecution" && item.cwd === handle.reservation.cwd
    && (item.source === undefined || item.source === "agent" || item.source === "unifiedExecStartup")
    && (item.command === command || item.command === "/bin/zsh -c '" + command + "'");
}

function token(value: unknown): value is string {
  return typeof value === "string" && value.trim() === value && terminalWord(value);
}

// ProbeRpc observer for one finite command. Keep the live item separate from
// the terminal notification and require independent history on every read.
export function commandStream(handle: WorkerHandle, command: string) {
  let start: { itemId: string; processId: string | null } | undefined;
  let end: Item | undefined;
  let invalid = false;
  function observe(frame: Item) {
    const { method, params } = frame;
    if (invalid || (method !== "item/started" && method !== "item/completed")) return;
    if (!isRecord(params) || !token(params.threadId)) { invalid = true; return; }
    if (params.threadId !== handle.session.id) return;
    const { item, turnId, threadId } = params;
    if (turnId !== handle.turn || !isRecord(item)
      || !isDeepStrictEqual(frame, { method, params: { item, turnId, threadId } })) { invalid = true; return; }
    if (item.type === "agentMessage" || item.type === "reasoning" || item.type === "userMessage") return;
    const { id, processId, status, aggregatedOutput, durationMs, exitCode } = item;
    if (end || !token(id) || !id.startsWith("exec-") || !GENERATION.test(id.slice(5))
      || (processId !== null && !token(processId)) || !isDeepStrictEqual(item, {
        type: "commandExecution", id, command: "/bin/zsh -c '" + command + "'", cwd: handle.reservation.cwd,
        processId, source: "unifiedExecStartup",
        status, commandActions: [{ type: "unknown", command }], aggregatedOutput, exitCode, durationMs,
      })) { invalid = true; return; }
    if (method === "item/started" && !start && status === "inProgress"
      && exitCode === null && aggregatedOutput === null && durationMs === null) {
      start = { itemId: id, processId };
    } else if (method === "item/completed" && start && id === start.itemId
      && (start.processId === null || start.processId === processId)
      && typeof aggregatedOutput === "string" && typeof durationMs === "number" && Number.isSafeInteger(durationMs) && durationMs >= 0
      && ((status === "completed" && exitCode === 0)
        || (status === "failed" && (exitCode === null || (Number.isSafeInteger(exitCode) && exitCode !== 0))))) {
      end = structuredClone(item);
    } else invalid = true;
  }
  return {
    observe,
    state: () => invalid ? "invalid" : end ? "completed" : start ? "running" : "waiting",
    running: () => !invalid && !end && start ? { itemId: start.itemId, processId: start.processId } : undefined,
    confirms: (item: Item) => !invalid && !!end && isDeepStrictEqual(item, end),
  };
}
