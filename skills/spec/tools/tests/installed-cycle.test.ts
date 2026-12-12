import { expect, test } from "bun:test";
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { EntryReceipt } from "../runtime/codex/entry-success";
import { runInstalledCycle, type InstalledCyclePort, type InstalledCycleRequest } from "../runtime/codex/installed-cycle";
import { entryFile, successFile } from "../runtime/codex/managed-entry-intent";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { holder } from "./claims-managed-fixture";
import { nativeThread } from "./codex-fixture";
import { fakeCheckout } from "./command-deps";
import { createTree } from "./tree";

type Deps = NonNullable<Parameters<typeof runInstalledCycle>[2]>;
const denied = { ok: false, reason: "private authority data" } as const;
const phase = { spec: "alpha", phase: "1", head: "a".repeat(40), branch: "feat/alpha", docs: "branch", defaultBranch: "main" } as const;
const receipt: EntryReceipt = {
  schema: 1, nonce: "nonce", binding: "binding", claim: "claim", pickup: "pickup", registration: { kind: "skipped", reason: "branch" },
};

function fixture(runtime: "claude" | "codex") {
  const tree = createTree("installed-cycle-");
  const cwd = realpathSync(tree.root);
  const common = join(cwd, ".git");
  const { runner } = fakeCheckout({ commonDir: common });
  const own = { source: runtime === "codex" ? LOCAL_CODEX : CLAUDE_CODE_SOURCE, id: "original" };
  const revision = "sha256:" + "c".repeat(64);
  const generation = crypto.randomUUID();
  const executionPath = runtime === "codex" ? "/codex/skills/spec/SKILL.md" : "/claude";
  const base = { shared: true, cwd, target: phase, revision, generation, expectedOwn: own, executionPath } as const;
  const args = runtime === "codex"
    ? ["--skill", executionPath, "--revision", revision, "--request", "execute alpha 1"] : ["execute", "alpha", "1"];
  const file = entryFile(gitAt(cwd, runner), own, phase);
  if (!file.ok) throw Error(file.reason);
  const path = file.value;
  const state = {
    turn: "one", past: [] as { id: string; status: string }[], init: "init", holder, approved: true,
    effect: [] as string[], closed: 0, missingRestart: false, fork: false, active: "",
  };
  const port: InstalledCyclePort = {
    async read() { throw Error("unexpected live read"); },
    async authorize(scope) {
      if (!state.approved) return denied;
      const completed = scope.priorTurn && scope.priorTurn !== state.turn ? { completed: scope.priorTurn } : {};
      return { ok: true, value: { scope, turn: state.turn, approved: true, restarted: !state.missingRestart, ...completed } };
    },
  };
  const deps: Deps = {
    runner,
    async actor() { return { ok: true, value: { common, holder: state.holder } }; },
    async select() {
      return { ok: true, value: { cwd, own, revision, runtime, claudeRoot: "/claude", codexRoot: "/codex",
        selectionId: runtime === "codex" ? state.turn : state.init } };
    },
    writer(_, current, verify) { return current === generation ? verify() : denied; },
    async connect() {
      if (runtime !== "codex") throw Error("unexpected Codex connection");
      return { ok: true, value: {
        close() { state.closed++; },
        async request(method, params) {
          if (params.threadId !== own.id) return denied;
          if (method === "thread/read") {
            const thread = nativeThread(own.id, cwd).thread;
            return { ok: true, value: { thread: { ...thread, forkedFromId: state.fork ? "fork" : null,
              status: { type: "active", activeFlags: [] } } } };
          }
          if (method !== "thread/turns/list") return denied;
          return { ok: true, value: { data: [{ id: state.active || state.turn, status: "inProgress" }, ...state.past], nextCursor: null } };
        },
      } };
    },
    async start(request) {
      state.effect.push(request.action);
      if (request.action === "file-note") return { ok: true, value: { kind: "local-note" } };
      saveIntent(request);
      if (request.action === "resume") return { ok: true, value: { kind: "orientation", pack: "first", orientation: "token" } };
      writeFileSync(successFile(path), "local-proof");
      return { ok: true, value: { kind: "ready", pack: "next", receipt } };
    },
    async handoff(request) {
      state.effect.push(request.action);
      if ("executionPath" in request || request.runtime !== runtime || request.codexRoot !== "/codex"
        || request.claudeRoot !== "/claude") return denied;
      return { ok: true, value: { kind: "unopened", branch: phase.branch, opensAfter: ["1"] } };
    },
  };
  function saveIntent({ action, target }: Parameters<Deps["start"]>[0]) {
    const stage = action === "resume" ? "orientation" : "claim";
    const orientationTurn = runtime === "codex" && action === "resume" ? state.turn : undefined;
    writeFileSync(path, JSON.stringify({ schema: 1, own, holder, cwd, target, generation, stage, orientationTurn }));
  }
  const start = { ...base, args, action: "execute" } as const;
  const end = { ...base, action: "handoff", receipt, head: "b".repeat(40), note: "Continue", plan: { kind: "files" },
    executionPath: runtime === "codex" ? "/codex/skills/spec-handoff/SKILL.md" : "/claude" } as const;
  const send = (request: InstalledCycleRequest, authority = port) => runInstalledCycle(structuredClone(request), authority, { ...deps });
  return { tree, state, start, end, send, port, path, deps, saveIntent };
}

test.each(["claude", "codex"] as const)("installed %s requires fresh scoped consent and a completed earlier entry", async (host) => {
  const { tree, state, start, end, send, port, path } = fixture(host);
  try {
    expect((await send(end)).ok).toBeFalse();
    state.approved = false;
    const refused = await send(start);
    expect(refused.ok).toBeFalse();
    expect(JSON.stringify(refused)).not.toContain("private authority");
    state.approved = true;
    state.missingRestart = true;
    expect((await send(start)).ok).toBeFalse();
    state.missingRestart = false;
    expect((await send({ ...start, generation: crypto.randomUUID() })).ok).toBeFalse();
    expect((await send(start, { ...port, authorize(scope, signal) {
      scope.request.target.phase = "2";
      return port.authorize(scope, signal);
    } })).ok).toBeFalse();
    expect(state.effect).toEqual([]);
    expect((await send(start)).ok).toBeTrue();
    expect((await send(end)).ok).toBeFalse();
    state.turn = "two";
    state.past = [{ id: "one", status: "completed" }];
    expect((await send(end, { ...port, async authorize(scope) {
      return { ok: true, value: { scope, turn: state.turn, restarted: true, approved: true } };
    } })).ok).toBeFalse();
    expect((await send({ ...end, receipt: { ...receipt, binding: "other" } })).ok).toBeFalse();
    expect((await send({ ...end, receipt: { ...receipt, nonce: "other" } })).ok).toBeFalse();
    expect((await send(end, { ...port, async authorize(scope, signal) {
      state.holder = { ...holder, user: "other" };
      return port.authorize(scope, signal);
    } })).ok).toBeFalse();
    state.holder = holder;
    if (host === "claude") {
      state.init = "restarted";
      expect((await send(end)).ok).toBeFalse();
      state.init = "init";
    } else {
      state.fork = true;
      expect((await send(end)).ok).toBeFalse();
      state.fork = false;
      state.active = "different";
      expect((await send(end)).ok).toBeFalse();
      state.active = "";
      for (const past of [[], [{ id: "one", status: "failed" }], [...state.past, ...state.past]]) {
        state.past = past;
        expect((await send(end)).ok).toBeFalse();
      }
      state.past = [{ id: "one", status: "completed" }];
      expect((await send({ ...end, executionPath: "/codex/skills/spec-execute/SKILL.md" })).ok).toBeFalse();
    }
    expect(state.effect).toEqual(["execute"]);
    expect((await send(end)).ok).toBeTrue();
    writeFileSync(successFile(path), "different");
    expect((await send(end)).ok).toBeFalse();
    expect(state.effect).toEqual(["execute", "handoff"]);
    expect(existsSync(join(start.cwd, ".git/spec-board/workspace.lock"))).toBeFalse();
  } finally { tree.cleanup(); }
});

test("a confirmed resume must match the saved orientation and handoff must follow the execution turn", async () => {
  const { tree, state, start, end, send } = fixture("codex");
  try {
    const first = { ...start, action: "resume", args: start.args.map(arg => arg.replace("execute", "resume")) } as const;
    const confirm = { ...first, action: "confirm", confirmed: true, orientation: "token", args: [...first.args, "--confirmed"] } as const;
    expect((await send(first)).ok).toBeTrue();
    expect((await send(confirm)).ok).toBeFalse();
    state.turn = "two";
    state.past = [{ id: "one", status: "completed" }];
    expect((await send({ ...confirm, orientation: "another" })).ok).toBeFalse();
    expect((await send({ ...confirm, args: [...confirm.args, "--confirmed", "--request", "resume beta 1"] })).ok).toBeFalse();
    expect((await send(confirm)).ok).toBeTrue();
    state.turn = "three";
    expect((await send(end)).ok).toBeFalse();
    state.past.unshift({ id: "two", status: "completed" });
    expect((await send(end)).ok).toBeTrue();
    expect(state.effect).toEqual(["resume", "confirm", "handoff"]);
  } finally { tree.cleanup(); }
});

test("entry consent never authorizes a file edit or a second dispatch on an uncertain outcome", async () => {
  const { tree, state, send, start, end, deps, port } = fixture("codex");
  try {
    expect((await send(start)).ok).toBeTrue();
    const edit = { ...start, action: "file-note", receipt, note: "Next" } as const;
    state.approved = false;
    expect((await send(edit)).ok).toBeFalse();
    state.approved = true;
    expect((await send(edit)).ok).toBeTrue();
    state.turn = "later";
    state.past = [{ id: "one", status: "completed" }];
    deps.handoff = async () => { state.effect.push("send"); throw Error("private text"); };
    const result = await runInstalledCycle(end, port, deps);
    expect(result.ok).toBeFalse();
    if (!result.ok) expect(result.reason).toContain("reconcile");
    expect(state.effect).toEqual(["execute", "file-note", "send"]);
  } finally { tree.cleanup(); }
});

test("a sync orientation cannot approve execution or skip the native turn and lease refresh", async () => {
  const { tree, state, start, send, deps, saveIntent } = fixture("codex");
  try {
    const syncReceipt = { binding: "sync", digest: "digest" };
    deps.start = async (request) => {
      state.effect.push(request.action);
      saveIntent(request);
      if (request.action === "resume") return { ok: true, value: { kind: "orientation", pack: "sync", syncReceipt } };
      return { ok: true, value: { kind: "reorient", target: { ...request.target, head: "d".repeat(40) } } };
    };
    const first = { ...start, target: { ...phase, docs: "main" }, action: "resume",
      args: start.args.map(arg => arg.replace("execute", "resume")) } as const;
    expect((await send(first)).ok).toBeTrue();
    const common = { ...first, confirmed: true, args: [...first.args, "--confirmed"] } as const;
    const sync = { ...common, action: "sync", syncReceipt } as const;
    expect((await send(sync)).ok).toBeFalse();
    state.turn = "two";
    state.past = [{ id: "one", status: "completed" }];
    expect((await send({ ...common, action: "confirm", orientation: syncReceipt.binding })).ok).toBeFalse();
    expect((await send({ ...sync, syncReceipt: { ...syncReceipt, digest: "different" } })).ok).toBeFalse();
    const select = deps.select;
    deps.select = async (input) => existsSync(join(start.cwd, ".git/spec-board/workspace.lock")) ? denied : select(input);
    expect((await send(sync)).ok).toBeFalse();
    deps.select = select;
    expect((await send(sync)).ok).toBeTrue();
    expect((await send(sync)).ok).toBeFalse();
    expect(state.effect).toEqual(["resume", "sync"]);
  } finally { tree.cleanup(); }
});

test.each(["turn", "holder", "marker"] as const)("a changed %s after dispatch cannot certify entry or trigger a retry", async (change) => {
  const { tree, state, send, deps, start, end, path } = fixture("codex");
  try {
    const enter = deps.start;
    deps.start = async (request) => {
      const outcome = await enter(request);
      if (change === "turn") state.turn = "replacement";
      if (change === "holder") state.holder = { ...holder, host: "different" };
      if (change === "marker") writeFileSync(path + ".installed", '{"schema":2}');
      return outcome;
    };
    const result = await send(start);
    expect(result.ok).toBeFalse();
    if (!result.ok) expect(result.reason).toContain("reconcile");
    expect(existsSync(path + ".installed")).toBe(change === "marker");
    state.turn = "later";
    state.past = [{ id: "one", status: "completed" }];
    state.holder = holder;
    expect((await send(end)).ok).toBeFalse();
    if (change === "marker") expect((await send(start)).ok).toBeFalse();
    expect(state.effect).toEqual(["execute"]);
  } finally { tree.cleanup(); }
});
