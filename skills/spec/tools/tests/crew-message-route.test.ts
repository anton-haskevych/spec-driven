import { prStatus } from "../commands/pr/status";
import { prView } from "./pr-factories";
import { stubRunner } from "./stub-runner";
import { expect, test } from "bun:test";
import { realpathSync, readFileSync } from "node:fs";
import { workerRpc } from "../runtime/codex/worker-rpc";
import { deliverWorkerMessage, messageWorker } from "../runtime/codex/worker-message";
import { nativeCrew } from "../runtime/codex/native-crew";
import { withSessionHost } from "../runtime/crew-host";
import { crewTree } from "./crew-tick-fast";
import { fastCrewDeps } from "./crew-fake-deps";
import { assignedWorker } from "./crew-native-fixture";

test("a targeted steer preserves the failed worker read without quoting the response", async () => {
  const tree = crewTree();
  try {
    const cwd = realpathSync(tree.root);
    const f = await assignedWorker();
    const path = tree.run({ overseer: "codex-controller", launched: [{ id: "codex-worker", title: "alpha execute 1", at: "now" }] });
    const saved = readFileSync(path, "utf8");
    const deps = fastCrewDeps(cwd);
    const sends: string[] = [];
    const rpc: typeof f.rpc = { close() {}, async request(method, params) {
      if (method.startsWith("turn/")) sends.push(method);
      if (method === "thread/read" && params.threadId === "worker") return { ok: false, reason: "private payload" };
      return f.rpc.request(method, params);
    } };
    const host = nativeCrew({ own: f.host.own, cwd: "/work/repo", root: "/plugin", revision: f.host.revision, rpc, workers: () => f.handles });
    await host.refresh("wait");
    const failure = await withSessionHost(host, () => messageWorker(rpc, cwd, undefined, ["codex-worker", "private instruction"], host, "/plugin", deps))
      .catch((error: Error) => error.message);
    expect(failure).toMatch(/metadata.*thread\/read.*\d+ ms/);
    expect(failure).not.toContain("private");
    expect(sends).toEqual([]);
    expect(readFileSync(path, "utf8")).toBe(saved);
    f.history.unloaded = false;
    await expect(host.refresh()).rejects.toThrow(/discovery.*thread\/read.*\d+ ms/);
  } finally { tree.cleanup(); }
});

test.each([
  ["thread/turns/list", "history"], ["thread/items/list", "history"], ["thread/resume", "attachment"],
  ["turn/start", "start"], ["turn/steer", "steer"],
] as const)("failure of %s is attributed without exposing the payload", async (method, stage) => {
  const f = await assignedWorker();
  if (method === "turn/steer") {
    f.history.unloaded = false;
    f.complete("inProgress");
  }
  const rpc = workerRpc({ close() {}, async request(name, params) {
    if (name === method) return { ok: false, reason: "private payload" };
    if (name === "thread/resume") { f.history.unloaded = false; return { ok: true, value: {} }; }
    return f.rpc.request(name, params);
  } });
  const error = await deliverWorkerMessage(rpc, f.original, "private instruction", method !== "turn/steer", () => {})
    .catch((error: Error) => error.message);
  expect(error).toContain(stage + " · " + method);
  expect(error).toMatch(/\d+ ms/);
  expect(error).not.toContain("private");
});

test("a held worker cannot prevent a verified peer and independent PR status from progressing", async () => {
  const tree = crewTree();
  const pending = Promise.withResolvers<void>();
  const seen: string[] = [];
  const f = await assignedWorker();
  const slow = structuredClone(f.original);
  slow.session.id = "slow";
  slow.reservation.cwd = "/other";
  slow.reservation.launchKey = "other";
  const handles = [slow, f.original];
  const rpc: typeof f.rpc = { close() {}, async request(method, params) {
    if (method === "thread/read" && params.threadId === "slow") {
      seen.push("blocked");
      await pending.promise;
      return { ok: false, reason: "Codex RPC timed out" };
    }
    if (method === "thread/read" && params.threadId === "worker") seen.push("peer");
    return f.rpc.request(method, params);
  } };
  const host = () => nativeCrew({ own: f.host.own, cwd: "/work/repo", root: "/plugin", revision: f.host.revision, rpc, workers: () => handles });
  const roster = host();
  const sample = roster.refresh("roster");
  try {
    const caller = host();
    await caller.refresh("caller");
    const runner = stubRunner([[["gh", "pr", "view", "871"], { stdout: JSON.stringify(prView({ number: 871, state: "MERGED" })) }],
      [["git", "symbolic-ref"], { stdout: "origin/main\n" }]]);
    const result = await withSessionHost(caller, () => prStatus(tree.root, ["871"], runner));
    expect(result).toContain("verdict: merged");
    expect(seen).toEqual(["blocked", "peer"]);
  } finally { pending.resolve(); await sample; tree.cleanup(); }
  const jobs = roster.agents();
  expect(jobs.ok && jobs.value).toMatchObject([
    { id: "codex-slow", identityUnverified: true, state: "blocked", waitingFor: expect.stringContaining("timeout") },
    { id: "codex-worker", state: "done" },
  ]);
  expect(await roster.confirm(f.original)).toBeTrue();
  expect(await roster.confirm(slow)).toBeFalse();
});
