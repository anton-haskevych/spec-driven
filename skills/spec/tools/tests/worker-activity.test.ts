import { expect, test } from "bun:test";
import { ordinaryActivity, workerActions, type WorkerHistory } from "../runtime/codex/worker-activity";
import { lifecycleFixture } from "./worker-lifecycle-fixture";
import { nativeThread } from "./codex-fixture";
import { createTree } from "./tree";
import { scanWorkerPages } from "../runtime/codex/worker-pages";

test("worker history follows each cursor exactly once and checks identities across pages", async () => {
  const read = async (cursor?: string) => ({ data: [{ id: cursor ?? "new" }], nextCursor: cursor ? null : "old" });
  expect([...await scanWorkerPages(read, 1, row => row.id)]).toEqual(["new", "old"]);
  for (const bad of [
    { data: [{ id: "new" }], nextCursor: null },
    { data: [], nextCursor: "old" },
    { data: [], nextCursor: undefined },
    { data: [{ id: "one" }, { id: "two" }], nextCursor: null },
    { data: [null], nextCursor: null },
  ]) await expect(scanWorkerPages(async cursor => cursor ? bad : read(), 1, row => row.id)).rejects.toThrow();
  let count = 0;
  await expect(scanWorkerPages(async () => ({ data: [], nextCursor: String(++count) }), 1, row => row.id)).rejects.toThrow();
  expect(count).toBe(20);
});

test("only owned command exits and corroborated helper references inform a cleanup hold", () => {
  const worker = { id: "worker", cwd: "/tree" };
  const command = { type: "commandExecution", source: "agent", id: "test", command: "bun test",
    cwd: worker.cwd, status: "completed", exitCode: 0, processId: null };
  const spawn = { type: "collabAgentToolCall", status: "completed", senderThreadId: worker.id,
    tool: "spawnAgent", receiverThreadIds: ["helper"], agentsStates: {} };
  const sleep = { type: "sleep", id: "pause", durationMs: 500, startedAtMs: 1000, completedAtMs: 1500 };
  const tool = { type: "mcpToolCall", server: "chrome-devtools", tool: "click", status: "failed" };
  expect(workerActions(worker, [command, sleep, tool, { ...command, id: "build", exitCode: 1, status: "failed" }, spawn]))
    .toEqual({ commands: 2, helpers: new Set(["helper"]) });
  for (const action of [
    { ...command, cwd: "/other" }, { ...command, exitCode: null }, { ...command, status: "inProgress" },
    { ...tool, status: "unknown" }, { ...tool, tool: "" }, { ...tool, server: null },
    { ...command, source: "userShell" }, { ...command, processId: 42 }, { ...command, type: "other" },
    { ...spawn, senderThreadId: "other" }, { ...spawn, receiverThreadIds: [worker.id] }, { ...spawn, status: "failed" },
  ]) expect(workerActions(worker, [action])).toBeUndefined();
});

test.each(["active", "missing", "reparented", "unknown", "empty", "late", "no report", "incomplete", "ok"])(
  "subagent completion reports require independent history and terminal evidence (%s)", async fault => {
    const tree = createTree("worker-helper-");
    try {
      const handle = await lifecycleFixture(tree).owned();
      const { reservation: { cwd }, session: { id } } = handle;
      const child = { ...nativeThread("helper", cwd, id).thread, createdAt: 1, ephemeral: false, sessionId: id };
      const event = { id: "event", type: "subAgentActivity", agentThreadId: child.id, kind: "completed" };
      const command = { type: "commandExecution", id: "read", command: "ls", cwd, status: "completed",
        source: "agent", processId: null, exitCode: 0 };
      let reads = 0;
      const page = (data: object[]) => ({ ok: true, value: { data, nextCursor: null } } as const);
      const read: WorkerHistory = async call => {
        if (call.method === "thread/list") return page(call.archived || fault === "missing" ? [] : [child]);
        expect(call.threadId).toBe(child.id);
        if (call.method === "thread/read") {
          const status = fault === "active" || (++reads > 1 && fault === "late") ? { type: "active", activeFlags: [] } : child.status;
          return { ok: true, value: { thread: { ...child, status, parentThreadId: fault === "reparented" ? "other" : id } } };
        }
        if (call.method === "thread/turns/list") return page([{ id: "work", status: "completed" }]);
        if (call.method === "thread/items/list") return page(fault === "empty" ? [] : [
          { turnId: "work", item: { id: "final", type: "agentMessage", phase: "final_answer", text: fault === "no report" ? "" : "done" } },
          { turnId: "work", item: fault === "incomplete" ? { ...command, exitCode: null } : command },
        ]);
        if (fault === "unknown") return { ok: false, reason: "unavailable" };
        return page([]);
      };
      const result = ordinaryActivity(handle, [command, event], read, new AbortController().signal);
      if (fault === "unknown") await expect(result).rejects.toThrow();
      else {
        const observation = await result;
        expect(observation.descendants).toBe("unknown");
        expect(observation.reason).toBe(fault === "ok" ? "2 commands, 1 helper, OS descendants unverified"
          : fault === "missing" ? "helper ancestry unverified" : "helper activity unverified");
      }
    } finally { tree.cleanup(); }
  },
);
