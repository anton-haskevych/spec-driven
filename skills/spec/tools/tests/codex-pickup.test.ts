import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runCodexEntry, type CodexEntryDeps, type CodexEntryRequest } from "../runtime/codex/entry";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { createContextFixture } from "./context-fixture";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";
import type { Runner } from "../core/run";

let original: Tree;
let pilot: ReturnType<typeof createContextFixture>;
const head = "a".repeat(40);
function checkout(cwd: string, commit = head, status = ""): Runner {
  const worktree = ["git", "--no-optional-locks", "worktree", "list", "--porcelain"];
  const lines = ["worktree " + cwd, "HEAD " + commit, "branch refs/heads/main", "", ""];
  const stub = gitStub({ commonDir: join(cwd, ".git"), answers: [
    [["git", "remote", "get-url", "origin"], { code: 1 }],
    [[...worktree, "-z"], { stdout: lines.join("\0") }],
    [worktree, { stdout: lines.join("\n") }],
    [["git", "rev-parse", "--verify", "HEAD"], { stdout: commit }],
    [["git", "--no-optional-locks", "status", "--porcelain", "--untracked-files=all"], { stdout: status }],
  ] });
  const legacy = gitStub({ commonDir: original.root });
  return { run(argv, opts) { return (opts?.cwd === original.root ? legacy : stub).run(argv); } };
}
let deps: CodexEntryDeps;
let launch: CodexEntryRequest;
let threads: Record<string, ReturnType<typeof nativeThread>>;
let calls: string[];
let prompt: unknown;
let lose: string;
let confirmed: boolean;

const request: ProbeRpc["request"] = async (method, params) => {
  calls.push(method);
  const cwd = launch.cwd;
  if (method === "thread/start") {
    expect(params).toEqual({ cwd });
    threads.next = nativeThread("next", cwd);
  }
  if (method === "turn/start") {
    expect(params.threadId).toBe("next");
    prompt = params.input;
  }
  if (lose === method) return { ok: false, reason: "disconnected" };
  const first = { id: "orientation", status: confirmed ? "completed" : "inProgress" };
  const latest = confirmed ? { id: "second", status: "inProgress" } : first;
  switch (method) {
    case "thread/start": return { ok: true, value: { cwd, ...threads.next } };
    case "thread/read": return { ok: true, value: threads[String(params.threadId)] };
    case "turn/start": return { ok: true, value: { turn: first } };
    case "thread/turns/list": return { ok: true, value: { data: [params.sortDirection === "asc" ? first : latest], nextCursor: null } };
    case "thread/items/list": return { ok: true, value: { data: [{ turnId: first.id, item: { type: "userMessage", content: prompt } }] } };
    default: throw Error("unexpected RPC: " + method);
  }
};

beforeEach(() => {
  original = createTree("pickup-original-");
  pilot = createContextFixture();
  pilot.write("in-flight/phase-2.md", "# Pending\n\n## Needs you\n- Parked now: Which tax rate?\n");
  mkdirSync(join(pilot.project, ".git"));
  const assets = inspectCandidate(join(import.meta.dir, "../../../.."));
  if (!assets.ok) throw Error(assets.reason);
  launch = { cwd: realpathSync(pilot.project), legacyProjectDir: original.root, revision: assets.value.revision,
    request: { mode: "handoff", name: "checkout", hint: "2" }, continueAt: head };
  threads = { old: nativeThread("old", launch.cwd) };
  lose = "";
  calls = [];
  confirmed = false;
  deps = { env: { CODEX_THREAD_ID: "old" }, hookStateDir: original.root, assets: assets.value, runner: checkout(launch.cwd),
    now: () => "2026-12-11T12:00:00Z", observe: fixtureObserver(threads, []),
    connectPickup: async () => ({ ok: true, value: { request, close() {} } }) };
});
afterEach(() => { original.cleanup(); pilot.cleanup(); });

test("a lost turn acknowledgement never launches twice or lets the outgoing session write", async () => {
  lose = "turn/start";
  const outcome = await runCodexEntry(launch, deps);
  expect(outcome).toMatchObject({ ok: false, reason: expect.stringContaining("uncertain") });
  const retry = await runCodexEntry(launch, deps);
  expect(retry).toMatchObject({ ok: true, value: expect.stringContaining("next") });
  expect(calls.filter(c => c === "thread/start")).toHaveLength(1);
  expect(calls.filter(c => c === "turn/start")).toHaveLength(1);
  delete threads.next;
  const tick = { ...launch, continueAt: undefined, command: ["phase", "tick", "checkout", "2", "#1"] };
  expect((await runCodexEntry(tick, deps)).ok).toBe(false);
  expect(readFileSync(join(pilot.spec(), "phases/phase-2.md"), "utf8")).toContain("- [ ] model");
});

function resume(approved = false): CodexEntryRequest {
  return { ...launch, continueAt: undefined, request: { mode: "resume", name: "checkout", hint: "2" },
    skill: join(deps.assets.root, "skills/spec/SKILL.md"), ...(approved ? { confirmed: true, command: ["context", "execute", "checkout", "2"] } : {}) };
}

function pickup() {
  return { ...deps, env: { CODEX_THREAD_ID: "next" } };
}

test("handoff to an independent root preserves parked work and enforces a separate Stage B turn", async () => {
  threads.recon = nativeThread("recon", launch.cwd, "old");
  const outcome = await runCodexEntry(launch, deps);
  expect(outcome).toMatchObject({ ok: true, value: expect.stringContaining("Stage A and confirmation pending") });
  expect(JSON.stringify(prompt)).toContain(launch.continueAt!);
  expect(JSON.stringify(prompt)).toContain("resume checkout 2");
  const early = await runCodexEntry(resume(true), pickup());
  expect(early.ok).toBe(false);
  const a = await runCodexEntry(resume(), pickup());
  if (!a.ok) throw Error(a.reason);
  expect(a.value).toContain("Stage A only");
  expect(a.value).toContain("Which tax rate?");
  expect(a.value).not.toContain("gotcha-a.md");
  expect(await runCodexEntry(resume(true), pickup())).toMatchObject({ ok: false, reason: expect.stringContaining("separate confirmation") });
  confirmed = true;
  const b = await runCodexEntry(resume(true), pickup());
  if (!b.ok) throw Error(b.reason);
  expect(b.value).toContain("Picked: Phase 2");
  expect(b.value).toContain("gotcha-a.md");
  expect(b.value).toContain("Unanswered: stop and ask");
  const follow = { ...resume(true), command: ["lessons", "recall", "src/Checkout.java"] };
  expect((await runCodexEntry(follow, pickup())).ok).toBe(true);
  delete threads.old;
  expect((await runCodexEntry(follow, pickup())).ok).toBe(true);
  threads.unseen = nativeThread("unseen", launch.cwd, "old");
  expect(await runCodexEntry(follow, pickup())).toMatchObject({ ok: false, reason: expect.stringContaining("occupies") });
  delete threads.unseen;
  expect((await runCodexEntry(follow, { ...deps, env: { CODEX_THREAD_ID: "recon" } })).ok).toBe(false);
  threads.old = nativeThread("old", launch.cwd);
  delete threads.next;
  expect(await runCodexEntry(launch, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("ended this writer") });
  expect(readFileSync(join(pilot.spec(), "phases/phase-2.md"), "utf8")).toContain("- [ ] model");
});

test("only a previously observed idle delegate can remain after its outgoing root unloads", async () => {
  threads.recon = nativeThread("recon", launch.cwd, "old");
  expect((await runCodexEntry(launch, deps)).ok).toBe(true);
  delete threads.old;
  threads.stranger = nativeThread("stranger", launch.cwd, "old");
  expect((await runCodexEntry(resume(), pickup())).ok).toBe(false);
  delete threads.stranger;
  expect((await runCodexEntry(resume(), pickup())).ok).toBe(true);
  confirmed = true;
  const active = { type: "active", activeFlags: [] };
  threads.recon!.thread.status = active;
  expect((await runCodexEntry(resume(true), pickup())).ok).toBe(false);
  threads.recon = nativeThread("recon", launch.cwd, "old");
  expect((await runCodexEntry(resume(true), pickup())).ok).toBe(true);
});

test("neither a missing launch reply nor an empty subsequent scan proves a retry is safe", async () => {
  lose = "thread/start";
  expect(await runCodexEntry(launch, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("uncertain") });
  delete threads.next;
  expect(await runCodexEntry(launch, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("uncertain") });
  expect(calls).toEqual(["thread/start"]);
});

test("concurrent requests for one checkout start at most one thread and one turn", async () => {
  await Promise.all([runCodexEntry(launch, deps), runCodexEntry(launch, deps)]);
  expect(calls.filter(c => c === "thread/start")).toHaveLength(1);
  expect(calls.filter(c => c === "turn/start")).toHaveLength(1);
});

test("busy, dirty, stale and claimed checkouts refuse before creating any root", async () => {
  threads.other = nativeThread("other", launch.cwd);
  expect((await runCodexEntry(launch, deps)).ok).toBe(false);
  delete threads.other;
  expect((await runCodexEntry({ ...launch, continueAt: "b".repeat(40) }, deps)).ok).toBe(false);
  deps.runner = checkout(launch.cwd, head, "?? uncommitted");
  expect((await runCodexEntry(launch, deps)).ok).toBe(false);
  deps.runner = checkout(launch.cwd, "c".repeat(40));
  expect((await runCodexEntry(launch, deps)).ok).toBe(false);
  deps.runner = checkout(launch.cwd);
  pilot.write("../../../.git/spec-board/claims/checkout#2.json", JSON.stringify({ schemaVersion: 1, spec: "checkout", phase: "2", workspace: launch.cwd,
    claimedAt: "now", ref: { source: { runtime: "codex", key: "unknown-source" }, id: "other" } }));
  const fresh = { ...launch, continueAt: head };
  expect(await runCodexEntry(fresh, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("no stored claims") });
  expect(calls).toEqual([]);
});

test("the reserved thread cannot switch mode, package root, commit, phase, or native request", async () => {
  expect((await runCodexEntry(launch, deps)).ok).toBe(true);
  delete threads.old;
  const update = { ...resume(), request: { ...resume().request, mode: "update" } };
  expect((await runCodexEntry(update, pickup())).ok).toBe(false);
  const wrong = { ...resume(), request: { ...resume().request, hint: "1" } };
  expect((await runCodexEntry(wrong, pickup())).ok).toBe(false);
  const other = { ...pickup(), assets: { ...deps.assets, root: "/another" } };
  expect((await runCodexEntry({ ...resume(), skill: "/another/skills/spec/SKILL.md" }, other)).ok).toBe(false);
  prompt = [{ type: "text", text: "execute checkout 2" }];
  expect(await runCodexEntry(resume(), pickup())).toMatchObject({ ok: false, reason: expect.stringContaining("original resume request") });
  deps.runner = checkout(launch.cwd, "d".repeat(40));
  expect(await runCodexEntry(resume(), pickup())).toMatchObject({ ok: false, reason: expect.stringContaining("HEAD") });
});

test("a fork or changed checkout in the creation response never receives a turn", async () => {
  deps.connectPickup = async () => ({ ok: true, value: { close() {}, async request(method) {
    calls.push(method);
    const { thread } = nativeThread("fork", launch.cwd);
    return { ok: true, value: { cwd: launch.cwd, thread: { ...thread, forkedFromId: "old" } } };
  } } });
  expect(await runCodexEntry(launch, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("uncertain") });
  expect(calls).toEqual(["thread/start"]);
});

test("a busy recon child or raw command tail blocks handoff, and a busy predecessor blocks Stage B", async () => {
  const tail = { ...launch, command: ["phase", "tick", "checkout", "2", "#1"] };
  expect((await runCodexEntry(tail, deps)).ok).toBe(false);
  const observe = deps.observe;
  let active = "recon";
  deps.observe = async (input) => {
    const report = await observe(input);
    for (const s of report.snapshot.sessions) if (s.ref.id === active) s.status = "busy";
    return report;
  };
  threads.recon = nativeThread("recon", launch.cwd, "old");
  expect((await runCodexEntry(launch, deps)).ok).toBe(false);
  expect(calls).toEqual([]);
  active = "old";
  expect((await runCodexEntry(launch, deps)).ok).toBe(true);
  expect((await runCodexEntry(resume(), pickup())).ok).toBe(true);
  confirmed = true;
  expect(await runCodexEntry(resume(true), pickup())).toMatchObject({ ok: false, reason: expect.stringContaining("occupies") });
  active = "recon";
  expect((await runCodexEntry(resume(true), pickup())).ok).toBe(false);
  active = "next";
  expect((await runCodexEntry(resume(true), pickup())).ok).toBe(true);
  active = "old";
  expect((await runCodexEntry(resume(true), pickup())).ok).toBe(false);
});

test("a competitor arriving during connect prevents the first external launch", async () => {
  const connect = deps.connectPickup!;
  deps.connectPickup = (endpoint) => {
    threads.other = nativeThread("other", launch.cwd);
    return connect(endpoint);
  };
  expect(await runCodexEntry(launch, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("occupies") });
  expect(calls).toEqual([]);
});
