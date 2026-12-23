import { expect, test } from "bun:test";
import { workerActions } from "../runtime/codex/worker-activity";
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

