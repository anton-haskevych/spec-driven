import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { snapshotOf, type ClaudeJob } from "../runtime/claude/snapshot";
import type { StartRequest } from "../runtime/worker-host";
import { claudeHostOf } from "./crew-fake-deps";
import { assignedWorker, codexOn, nativeFixture } from "./crew-native-fixture";
import { stubRunner, type CannedRuns } from "./stub-runner";
import { createTree } from "./tree";

const SESSION = "a1234567-0000-4000-8000-000000000000";
const NOW = new Date("2026-12-22T10:00:00Z");
const request: StartRequest = { cwd: "/lane", title: "alpha execute 1", prompt: "/spec-driven:spec execute alpha 1", permissions: "bypassPermissions", brief: "/brief.md" };
const job: ClaudeJob = { sessionId: SESSION, settled: true, name: request.title, cwd: request.cwd, createdAt: "2026-12-22T10:00:01Z", updatedAt: "2026-12-22T10:00:02Z" };

function claude(runs: CannedRuns, ...jobs: [string, ClaudeJob][]) {
  const runner = stubRunner(runs);
  return { runner, host: claudeHostOf(() => snapshotOf({ jobs: new Map(jobs), processes: [] }, NOW), () => runner, { now: () => NOW }) };
}
const open = async (_: unknown, issue: () => void) => void issue();

test("Claude: a plain refusal starts nothing, a lost reply may have", async () => {
  const start = (code: number, stderr: string, ...jobs: [string, ClaudeJob][]) => claude([[["claude", "--bg"], { code, stderr }]], ...jobs).host.start(request, open);
  expect(await start(1, "Workspace not trusted.")).toEqual({ kind: "not-started", reason: "claude --bg failed: Workspace not trusted." });
  expect(await start(1, "crashed", ["a1234567", job])).toMatchObject({ kind: "uncertain" });
  expect(await start(143, "timed out after 60000 ms")).toMatchObject({ kind: "uncertain" });
  const { runner, host } = claude([]);
  expect(await host.start(request, async () => "the run is paused")).toEqual({ kind: "not-started", reason: "the run is paused" });
  expect(runner.calls).toEqual([]);
});

test("a start that is not there yet is unknown while its launcher may still run", async () => {
  const lost = { title: request.title, cwd: request.cwd, sentAt: NOW.toISOString() };
  const { host } = claude([]);
  expect(await host.find(lost, false)).toMatchObject({ kind: "unknown" });
  expect(await host.find(lost, true)).toEqual({ kind: "absent" });
  expect(await claude([], ["a1234567", job]).host.find(lost, false)).toMatchObject({ kind: "found", worker: { id: "a1234567" } });

  const f = nativeFixture();
  const thread = { title: request.title, cwd: f.lane, thread: { id: "worker", digest: "d".repeat(64) } };
  expect(await codexOn(f.rpc).find(thread, false)).toMatchObject({ kind: "unknown" });
  expect(await codexOn(f.rpc).find(thread, true)).toEqual({ kind: "absent" });
});

test("Claude: only an ended session is woken, and a copy of it never counts as delivered", async () => {
  const tree = createTree();
  try {
    const send = (stdout: string, more: CannedRuns = [], ...jobs: [string, ClaudeJob][]) =>
      claude([[["claude", "--bg", "--resume", SESSION, "go on"], { stdout }], ...more], ...jobs).host.send({ id: "a1234567", title: request.title }, { text: "go on", resume: true }, open);
    expect(await send("backgrounded · a1234567 · alpha", [], ["a1234567", job])).toEqual({ kind: "delivered" });
    const removed: CannedRuns = [[["claude", "stop"], {}], [["claude", "rm"], {}]];
    expect(await send("backgrounded · b7654321 · alpha", removed, ["a1234567", job])).toMatchObject({ kind: "not-delivered" });
    const copy: [string, ClaudeJob] = ["b7654321", { ...job, sessionId: "b7654321-0" }];
    expect(await send("backgrounded · b7654321 · alpha", [[["claude", "stop"], { code: 1 }], [["claude", "rm"], { code: 1 }]], ["a1234567", job], copy)).toMatchObject({ kind: "uncertain" });
    expect(await send("", [], ["a1234567", { ...job, settled: false, updatedAt: "2026-12-22T09:59:59Z" }])).toMatchObject({ kind: "not-delivered" });

    mkdirSync(join(tree.root, "projects/lane"), { recursive: true });
    writeFileSync(join(tree.root, "projects/lane", SESSION + ".jsonl"), JSON.stringify({ type: "user", message: { content: "go on" } }) + "\n");
    const listed = claudeHostOf(() => snapshotOf({ jobs: new Map([["a1234567", job]]), processes: [] }, NOW), undefined, { home: tree.root });
    const attempt = { resume: true, turns: "", boundary: "", input: Bun.CryptoHasher.hash("sha256", JSON.stringify("go on"), "hex") };
    expect(await listed.findSend({ id: "a1234567", title: "" }, attempt)).toEqual({ kind: "found" });
    expect(await listed.findSend({ id: "a1234567", title: "" }, { ...attempt, input: "" })).toMatchObject({ kind: "unknown" });
  } finally { tree.cleanup(); }
});

test("Codex: a stop ends the terminals of the interrupted turn too, and says so when something still runs", async () => {
  const f = await assignedWorker();
  f.history.unloaded = false;
  f.complete("inProgress");
  const calls: string[] = [];
  let obeys = true;
  const rpc: typeof f.rpc = { close() {}, async request(method, params) {
    if (method === "turn/interrupt" || method === "thread/backgroundTerminals/clean") {
      calls.push(method);
      if (obeys && method === "turn/interrupt") f.complete("interrupted");
      return { ok: true, value: {} };
    }
    return f.rpc.request(method, params);
  } };
  const stop = () => codexOn(rpc).stop({ id: "codex-worker", title: "" });
  expect(await stop()).toEqual({ ok: true, value: true });
  expect(calls).toEqual(["turn/interrupt", "thread/backgroundTerminals/clean"]);
  f.complete("inProgress");
  obeys = false;
  expect(await stop()).toMatchObject({ ok: false });
});
