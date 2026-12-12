import { afterAll, beforeAll, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { PickupConfirmation } from "../commands/managed-pickup";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import { parseInvocation } from "../runtime/codex/invocation";
import type { EntryOperation } from "../runtime/codex/managed-entry-intent";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { selectCodexSharedRequest, type CodexSharedRequest } from "../runtime/codex/shared-request";
import { holder } from "./claims-managed-fixture";
import { nativeThread } from "./codex-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { claimant } from "./runtime-claim-factories";
import { asyncStubRunner } from "./stub-runner";
import { createTree } from "./tree";

const tree = createTree("shared-request-");
const cwd = realpathSync(tree.root);
const codexRoot = realpathSync(join(import.meta.dir, "../../../.."));
const claudeRoot = join(cwd, "claude");
const expectedOwn = { source: LOCAL_CODEX, id: "initiator" };
const target = { spec: "alpha", phase: "2f", head: "a".repeat(40), branch: "feat/alpha", defaultBranch: "main", docs: "branch" } as const;
const common = { shared: true, generation: crypto.randomUUID(), target } as const;
const execute = { ...common, action: "execute" } as const;
const resume = { ...common, action: "resume" } as const;
const confirmation: PickupConfirmation = {
  ...target, cwd, own: expectedOwn, originKey: "origin", main: "b".repeat(40), recordHead: null, plan: "files", holder,
};
const confirm = { ...common, action: "confirm", confirmed: true, confirmation, orientationTurn: "orientation" } as const;
let revision: string;

beforeAll(() => {
  copyCandidateFiles(claudeRoot);
  const assets = inspectCandidate(codexRoot);
  if (!assets.ok) throw Error(assets.reason);
  revision = assets.value.revision;
});
afterAll(() => tree.cleanup());

function args(request: string, skill = "spec") {
  return ["--request", request, "--revision", revision, "--skill", join(codexRoot, "skills", skill, "SKILL.md")];
}

function input(operation: EntryOperation & { orientationTurn?: string }, argv: readonly string[]): CodexSharedRequest {
  return { cwd, args: argv, managed: { codexRoot, claudeRoot, revision, expectedOwn, operation } };
}

function fixture() {
  const calls: string[] = [];
  const state = {
    thread: nativeThread(expectedOwn.id, cwd),
    turns: [{ id: "orientation", status: "inProgress" }],
    env: { CODEX_THREAD_ID: expectedOwn.id, CLAUDE_CODE_SESSION_ID: "", CODEX_HOME: "" },
  };
  const active = { type: "active", activeFlags: [] };
  state.thread.thread.status = active;
  const socketPath = "/fixture/daemon.sock";
  const daemon = { status: "running", socketPath, appServerVersion: "0.177.1", cliVersion: "0.177.1" };
  const runner = asyncStubRunner([[["codex", "app-server", "daemon", "version"], { stdout: JSON.stringify(daemon) }]]);
  const rpc: ProbeRpc = {
    close() { calls.push("close"); },
    async request(method, params) {
      calls.push(method);
      expect(params.threadId).toBe(expectedOwn.id);
      if (method === "thread/read") return { ok: true, value: state.thread };
      if (method !== "thread/turns/list" || params.sortDirection !== "desc") throw Error("unexpected request");
      return { ok: true, value: { data: state.turns, nextCursor: null } };
    },
  };
  const deps = { env: state.env, runner, connect: async (path: string) => {
    expect(path).toBe(socketPath);
    return { ok: true, value: rpc } as const;
  } };
  return { state, calls, runner, select: (request: CodexSharedRequest) => selectCodexSharedRequest(request, deps) };
}

test("shared selection binds the actual candidate and exact explicit request without entering the pilot", async () => {
  const { select, calls } = fixture();
  for (const argv of [args("alpha phase 2f execute"), args("alpha phase-2f", "spec-execute")]) {
    const request = input(execute, argv);
    expect(() => parseInvocation(argv, codexRoot, () => false)).toThrow("--legacy-project");
    expect(await select(request)).toEqual({ ok: true, value: { cwd, runtime: "codex", ...request.managed } });
  }
  expect(calls).toEqual(["thread/read", "thread/turns/list", "close", "thread/read", "thread/turns/list", "close"]);
});

test("no inference, command tails, pilot options, alias confusion or duplicate selectors", async () => {
  const { select, runner } = fixture();
  const valid = args("execute alpha 2f");
  for (const argv of [
    args("execute alpha"), args("execute 2f"), args("execute beta 2f"), args("execute alpha 1"),
    args("resume alpha 2f"), args("execute alpha next"), args("alpha 2f", "spec-status"),
    args("execute alpha 2f", "spec-execute"), args("alpha 2f", "spec-resume"), args("alpha 2f", "spec-invalid"),
    valid.slice(0, 4), valid.slice(2), [...valid.slice(0, 5), join(claudeRoot, "skills/spec/SKILL.md")],
    [...valid, "--"], [...valid, "--", "push"], [...valid, "--legacy-project", cwd], [...valid, "--confirmed"],
    [...valid, "--request", "execute alpha 2f"], [...valid, "--revision", revision], [...valid, "--skill", valid[5]!],
  ]) expect((await select(input(execute, argv))).ok, argv.join(" ")).toBeFalse();
  expect(runner.calls).toEqual([]);
});

test("checks the running pair and native environment before connecting", async () => {
  const { select, state, runner } = fixture();
  const request = input(execute, args("execute alpha 2f"));
  for (const change of [{ revision: "stale" }, { claudeRoot: codexRoot }, { expectedOwn: claimant },
    { expectedOwn: { ...expectedOwn, id: "other" } }, { operation: { ...execute, generation: "" } }]) {
    expect((await select({ ...request, managed: { ...request.managed, ...change } })).ok).toBeFalse();
  }
  expect((await select(input(execute, ["--revision", "stale", ...request.args.slice(0, 2), ...request.args.slice(4)]))).ok).toBeFalse();
  for (const change of [{ CODEX_HOME: cwd }, { CLAUDE_CODE_SESSION_ID: "other" }, { CODEX_THREAD_ID: "" }]) {
    Object.assign(state.env, { CODEX_HOME: "", CLAUDE_CODE_SESSION_ID: "" }, change);
    expect((await select(request)).ok).toBeFalse();
  }
  expect(runner.calls).toEqual([]);
});

test("orientation binds the active native turn, confirmation retains its exact prior evidence", async () => {
  const { select, state } = fixture();
  const argv = args("alpha 2f", "spec-resume");
  const start = input(resume, argv);
  const oriented = await select(start);
  expect(oriented).toEqual({ ok: true, value: { ...start.managed, cwd, runtime: "codex",
    operation: { ...resume, orientationTurn: "orientation" } } });
  const approved = input(confirm, [...argv, "--confirmed"]);
  expect((await select(approved)).ok).toBeFalse();
  state.turns = [{ id: "approval", status: "inProgress" }, { id: "orientation", status: "completed" }];
  expect(await select(approved)).toEqual({ ok: true, value: { ...approved.managed, cwd, runtime: "codex" } });
  for (const request of [
    input(confirm, argv), input(resume, approved.args), input(confirm, [...args("execute alpha 2f"), "--confirmed"]),
    input({ ...confirm, orientationTurn: undefined }, approved.args), input({ ...confirm, orientationTurn: "other" }, approved.args),
    input({ ...confirm, confirmation: { ...confirmation, phase: "1" } }, approved.args),
    input({ ...confirm, confirmation: { ...confirmation, head: "c".repeat(40) } }, approved.args),
    input({ ...confirm, confirmation: { ...confirmation, own: claimant } }, approved.args),
    input({ ...confirm, confirmation: { ...confirmation, cwd: "/another" } }, approved.args),
  ]) expect((await select(request)).ok).toBeFalse();
  state.turns[1]!.status = "interrupted";
  expect((await select(approved)).ok).toBeFalse();
  state.turns = [{ id: "approval", status: "inProgress" }, { id: "other", status: "inProgress" },
    { id: "orientation", status: "completed" }];
  expect((await select(approved)).ok).toBeFalse();
});

test("missing, displaced or delegated thread and inactive turns stop before start", async () => {
  const { state, select } = fixture();
  const request = input(execute, args("execute alpha 2f"));
  const original = state.thread;
  for (const thread of [nativeThread("other", cwd), nativeThread(expectedOwn.id, "/other"),
    nativeThread(expectedOwn.id, cwd, "parent")]) {
    state.thread = thread;
    state.thread.thread.status = original.thread.status;
    expect((await select(request)).ok).toBeFalse();
  }
  state.thread = original;
  state.thread.thread.threadSource = "subagent";
  expect((await select(request)).ok).toBeFalse();
  state.thread.thread.threadSource = "user";
  for (const turns of [[], [{ id: "stale", status: "completed" }], [{ id: "", status: "inProgress" }]]) {
    state.turns = turns;
    expect((await select(request)).ok).toBeFalse();
  }
});

test("a changed initiating identity during discovery cannot use the pending request", async () => {
  const { select, state, calls } = fixture();
  const pending = select(input(execute, args("execute alpha 2f")));
  state.env.CODEX_THREAD_ID = "changed";
  expect((await pending).ok).toBeFalse();
  expect(calls.at(-1)).toBe("close");
});
