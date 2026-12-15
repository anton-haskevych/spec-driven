import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { captureActiveCodex } from "../runtime/codex/active-capture";
import { inspectCandidate, type CandidateAssets } from "../runtime/codex/candidate";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { writerSelectionReader, type WriterSelectionSession } from "../runtime/codex/writer-selection";
import { nativeThread } from "./codex-fixture";
import { copyTestPackage } from "./review-package";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let cwd: string;
let assets: CandidateAssets;
let capture: typeof captureActiveCodex;
const ref = { id: "initiator", source: LOCAL_CODEX };

beforeAll(async () => {
  tree = createTree("active-capture-");
  cwd = realpathSync(tree.root);
  const root = join(cwd, "candidate");
  await copyTestPackage(root, ["codex/active-capture.ts"]);
  const found = inspectCandidate(root);
  if (!found.ok) throw Error(found.reason);
  assets = found.value;
  capture = (await import(join(root, "skills/spec/tools/runtime/codex/active-capture.ts"))).captureActiveCodex;
});
afterAll(() => tree?.cleanup());

function fixture() {
  const { root, revision, version } = assets;
  const executionPath = join(root, "skills/spec-execute/SKILL.md");
  const input = { cwd, expectedOwn: structuredClone(ref), executionPath, revision };
  const skill = { type: "skill", name: "spec-driven:spec-execute", path: executionPath };
  const text = { type: "text", text: "private user input" };
  const message = { type: "userMessage", id: "input", content: [text, skill] };
  const turn = { id: "current", status: "inProgress", items: [message] };
  const latest = { id: turn.id, status: turn.status };
  const thread = { ...nativeThread(ref.id, cwd).thread, status: { type: "active", activeFlags: [] }, turns: [turn] };
  const plugin = { id: "spec-driven@test", name: "spec-driven", enabled: true, installed: true,
    availability: "AVAILABLE", disabledReason: null, localVersion: version };
  const canonical = { name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md"), pluginId: plugin.id, enabled: true };
  const alias = { ...canonical, name: skill.name, path: executionPath };
  const daemon = { socketPath: "/fixture.sock", status: "running", cliVersion: "0.177.1", appServerVersion: "0.177.1" };
  const env = { CODEX_THREAD_ID: ref.id, CODEX_HOME: "" };
  const calls: string[] = [];
  const control = { closed: 0, duringCatalog() {} };
  const rpc: ProbeRpc = {
    async request(method, params) {
      calls.push(method);
      switch (method) {
        case "thread/read":
          expect(params).toEqual({ threadId: ref.id, includeTurns: true });
          return { ok: true, value: { thread } };
        case "thread/turns/list":
          expect(params).toEqual({ threadId: ref.id, sortDirection: "desc", limit: 1 });
          return { ok: true, value: { data: [latest], nextCursor: null } };
        case "plugin/installed":
          control.duringCatalog();
          return { ok: true, value: { marketplaces: [{ name: "test", plugins: [plugin] }], marketplaceLoadErrors: [] } };
        case "skills/list":
          expect(params).toEqual({ cwds: [cwd], forceReload: true });
          return { ok: true, value: { data: [{ cwd, skills: [canonical, alias], errors: [] }] } };
        default: throw Error("unexpected native method");
      }
    },
    close() { control.closed++; },
  };
  const start = (signal?: AbortSignal) => capture(input, signal, {
    env,
    runner: { async run() { return { code: 0, stdout: JSON.stringify(daemon), stderr: "" }; } },
    async connect(path) {
      expect(path).toBe(daemon.socketPath);
      return { ok: true, value: rpc };
    },
  });
  return { input, message, skill, text, turn, latest, thread, plugin, alias, daemon, env, calls, rpc, control, start };
}

async function selection(row: WriterSelectionSession) {
  const read = writerSelectionReader({ revision: assets.revision, async read() {
    return { ok: true, value: { cwd, source: LOCAL_CODEX, state: "complete", sessions: [row] } };
  } });
  const result = await read(cwd, LOCAL_CODEX, new AbortController().signal);
  if (!result.ok) throw Error(result.reason);
  return result.value.sessions[0]!.loaded;
}

test("direct active input binds the installed alias without retaining user text or inventing an acknowledgment", async () => {
  const f = fixture();
  const first = await f.start();
  if (!first.ok) throw Error(first.reason);
  expect(first.value.selectionId).toBe("current");
  const refreshed = await first.value.refresh();
  if (!refreshed.ok) throw Error(refreshed.reason);
  const row = refreshed.value;
  expect(JSON.stringify(row)).not.toContain(f.text.text);
  expect(row.receipts).toEqual([{ kind: "codex-skill", ref, cwd, assetsAtLoad: assets, observed: {
    threadId: ref.id, cwd, turnId: "current", messageId: f.message.id, skill: f.skill,
  } }]);
  expect(await selection(row)).toEqual([{ kind: "codex-skill", selectionId: "current", path: f.skill.path, revisionAtLoad: assets.revision }]);
  const receipt = row.receipts[0]!;
  if (!("observed" in receipt)) throw Error("expected observed receipt");
  const mixed = { ...receipt, params: { threadId: ref.id, input: [f.skill] }, result: { turn: f.latest } };
  expect(await selection({ ...row, receipts: [mixed] })).toEqual([]);
  for (const patch of [{ threadId: "wrong" }, { cwd: assets.root }, { turnId: "old" }, { messageId: "" }, { skill: f.text }]) {
    const changed = { ...receipt, observed: { ...receipt.observed, ...patch } };
    expect(await selection({ ...row, receipts: [changed] })).toEqual([]);
  }
  expect(f.control.closed).toBe(2);
  expect(f.calls.filter(method => method === "plugin/installed")).toHaveLength(2);
});

test("only the initiating root's single active skill can establish a bootstrap pin", async () => {
  const cases: Array<(f: ReturnType<typeof fixture>) => void> = [
    f => f.input.expectedOwn.id = "other", f => f.env.CODEX_HOME = cwd,
    f => f.thread.id = "other", f => f.thread.cwd = assets.root, f => f.thread.status.type = "idle",
    f => f.thread.threadSource = "subagent", f => Object.assign(f.thread, { forkedFromId: "author" }),
    f => f.latest.id = "prior", f => f.turn.status = "completed", f => f.latest.status = "completed",
    f => f.thread.turns.push(f.turn), f => f.turn.items.push(f.message), f => f.message.content.push(f.skill),
    f => f.message.content.pop(), f => f.skill.name = "spec-driven:spec-resume", f => f.skill.path = "/other",
    f => f.alias.enabled = false, f => f.plugin.enabled = false, f => f.input.revision = "sha256:" + "f".repeat(64),
    f => f.control.duringCatalog = () => { f.text.text = "steering"; },
  ];
  for (const change of cases) {
    const f = fixture();
    change(f);
    expect((await f.start()).ok, String(change)).toBeFalse();
  }
});

test("refresh compares the original turn, user input, endpoint, installation and executing bytes", async () => {
  const f = fixture();
  const result = await f.start();
  if (!result.ok) throw Error(result.reason);
  const refresh = result.value.refresh;
  f.message.id = "replacement";
  expect((await refresh()).ok).toBeFalse();
  f.message.id = "input";
  f.text.text += " changed";
  expect((await refresh()).ok).toBeFalse();
  f.text.text = "private user input";
  f.turn.id = f.latest.id = "another-active-turn";
  expect((await refresh()).ok).toBeFalse();
  f.turn.id = f.latest.id = "current";
  f.daemon.socketPath = "/second.sock";
  expect((await refresh()).ok).toBeFalse();
  f.daemon.socketPath = "/fixture.sock";
  f.alias.enabled = false;
  expect((await refresh()).ok).toBeFalse();
  f.alias.enabled = true;
  const path = join(assets.root, "skills/spec/execute.md");
  const original = readFileSync(path);
  try {
    writeFileSync(path, "same version, different contents");
    expect((await refresh()).ok).toBeFalse();
  } finally { writeFileSync(path, original); }
});

test("abort closes a blocked native read and never leaks private transport details", async () => {
  const f = fixture();
  expect((await f.start(AbortSignal.abort())).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
  f.rpc.request = async () => { throw Error(f.text.text); };
  const failure = await f.start();
  expect(failure.ok).toBeFalse();
  expect(JSON.stringify(failure)).not.toContain(f.text.text);
  f.rpc.request = () => new Promise(() => {});
  expect((await f.start(AbortSignal.timeout(30))).ok).toBeFalse();
  expect(f.control.closed).toBe(2);
});

test("a fresh app-server root can omit the optional analytics label", async () => {
  const f = fixture();
  Object.assign(f.thread, { threadSource: null, source: "vscode", ephemeral: false });
  expect((await f.start()).ok).toBeTrue();
  for (const patch of [
    { source: "unknown" }, { source: { subagent: "other" } }, { source: { subAgent: "other" } },
    { source: undefined }, { parentThreadId: "owner" }, { attachedToThreadId: "other" },
    { ephemeral: true }, { forkedFromId: "origin" }, { threadSource: "subagent" },
  ]) {
    const g = fixture();
    Object.assign(g.thread, { threadSource: null, source: "vscode", ephemeral: false }, patch);
    expect((await g.start()).ok, JSON.stringify(patch)).toBeFalse();
  }
});
