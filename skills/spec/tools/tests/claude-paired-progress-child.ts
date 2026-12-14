import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import { systemAsyncRunner, systemRunner, type Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import type { ClaudePairedDeps } from "../runtime/claude/paired-entry";
import { runClaudePairedHandoff, type ClaudeHandoffAuthority } from "../runtime/claude/paired-handoff";
import { runClaudePairedProgress, type ClaudeProgressAuthority } from "../runtime/claude/paired-progress";
import { inspectCandidate } from "../runtime/codex/candidate";
import { entryFile } from "../runtime/codex/managed-entry-intent";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

const home = homedir();
const cwd = process.cwd();
const claudeRoot = join(home, "candidate");
const codexRoot = join(home, "peer-package");
const claudeHome = join(home, ".claude");
const state = join(cwd, ".git/spec-board");
const git = gitAt(cwd, systemRunner);
const run = (...args: string[]) => unwrap(git.out(args));
assert.equal(cwd, join(home, "work"));
assert.equal(process.env.GIT_CONFIG_GLOBAL, "/dev/null");
assert.equal(Bun.main, join(claudeRoot, "skills/spec/tools/spec.ts"));
assert.deepEqual(Bun.argv.slice(1), [Bun.main, "context", "-"]);
assert.equal(realpathSync(run("remote", "get-url", "origin")), join(home, "origin.git"));
const { version, revision } = unwrap(inspectCandidate(claudeRoot));
const own = legacyClaudeRef("claude-caller");
type Decision = Extract<Awaited<ReturnType<ClaudeHandoffAuthority["authorize"]>>, { ok: true }>["value"];
type Ready = Decision["stageB"];
const evidence = join(home, "ready.json");

const stageB: Ready = JSON.parse(readFileSync(evidence, "utf8"));
const { receipt, pickup: { scope: { confirmation: target, generation } } } = stageB;
const { pid, procStart } = stageB.pickup.scope.receipt;
assert.equal(pid, process.ppid);
const runner: Runner = { run(argv, options) {
  if (argv[0] === "git") return systemRunner.run(argv, options);
  assert.equal(argv[0], "ps");
  return { code: 0, stdout: pid + " " + procStart + "\n", stderr: "" };
} };
const id = "spec-driven@spec-driven-marketplace";
const listing = { id, version, enabled: true, scope: "user", installPath: claudeRoot };
const plugin = { id, name: "spec-driven", installed: true, enabled: true, availability: "AVAILABLE", disabledReason: null, localVersion: version };
const skill = { pluginId: id, name: "spec-driven:spec", enabled: true, path: join(codexRoot, "skills/spec/SKILL.md") };
const daemon = { status: "running", socketPath: join(home, "fake.sock"), cliVersion: "0.177.1", appServerVersion: "0.177.1" };
const deps: ClaudePairedDeps = {
  capture: {
    entry: () => ({ cwd, main: Bun.main, argv: Bun.argv, env: process.env }),
    runner, claudeHome, marketplace: { async run() {
      return { code: 0, stdout: JSON.stringify([listing]), stderr: "" };
    } },
  },
  managed: {
    runner, env: process.env, claudeHome, startDirs: () => new Map(),
    asyncRunner: { async run(argv, options) {
      if (argv[0] === "git") return systemAsyncRunner.run(argv, options);
      if (argv[0] === "gh") return { code: 0, stdout: "[]", stderr: "" };
      assert.equal(argv[0], "codex");
      return { code: 0, stdout: JSON.stringify(daemon), stderr: "" };
    } },
    async connect() {
      return { ok: true, value: { close() {}, async request(method) {
        assert.equal(method, "thread/loaded/list");
        return { ok: true, value: { data: [], nextCursor: null } };
      } } };
    },
  },
  codex: { source: LOCAL_CODEX, async request(method) {
    if (method === "skills/list") return { ok: true, value: { data: [{ cwd, skills: [skill], errors: [] }] } };
    return { ok: true, value: { marketplaces: [{ name: "spec-driven-marketplace", plugins: [plugin] }], marketplaceLoadErrors: [] } };
  } },
};

const request = await Bun.stdin.text();
const file = unwrap(entryFile(git, own, target));
const init = { type: "system", subtype: "init", uuid: "native-init", session_id: own.id, cwd,
  plugins: [{ name: "spec-driven", path: claudeRoot, source: id, version }] };
const authority: ClaudeHandoffAuthority = {
  async read(dir, source) {
    assert.equal(dir, cwd);
    const kind = "claude-init";
    const sessions = source.runtime === "codex" ? [] : [{
      ref: own, cwd, active: { kind, uuid: init.uuid } as const,
      receipts: [{ kind, ref: own, cwd, init, assetsAtLoad: { root: claudeRoot, revision, version } } as const],
    }];
    return { ok: true, value: { cwd, source, state: "complete", sessions } };
  },
  async authorize(scope) {
    if (scope.action === "handoff") {
      assert.equal(scope.history.progress?.revisions.length, 1);
      assert.deepEqual(scope.history.commits.map(row => row.files), [[phasePath, overview], [notePath]]);
    }
    return { ok: true, value: { scope, stageB, turn: scope.action + "-turn", approved: true, unanswered: false } };
  },
};
const joined = target.plan === "joined";
const task = joined ? "4.1" : "#1";
const proof = "tests/checkout.ts";
const phasePath = "docs/specs/checkout/phases/phase-4.md";
const overview = "docs/specs/checkout/progress.md";
const notePath = "docs/specs/checkout/in-flight/phase-4.md";
const remote = (...args: string[]) => run("--git-dir", join(home, "origin.git"), ...args);
const claim = claimRef(target.spec, target.phase);
const mirror = join(state, "claims/checkout#4.json");
const local = (path: string) => readFileSync(path, "utf8");
const original = [local(file + ".success"), local(file + ".claude"), local(mirror), remote("rev-parse", claim)];
const before = run("ls-remote", "origin");
const input = { cwd, generation, receipt, request, action: "update", task, evidence: proof } as const;
const head = run("rev-parse", "HEAD");
const shown = joined ? head + " on origin/" + target.branch + " · " + proof : proof;
assert(receipt.registration.kind === "registered");
const board = receipt.registration.sha;
const phaseDoc = phaseDocPath(target.spec, target.phase);
const phaseVersion = joined ? remote("rev-parse", board + ":" + phaseDoc) : undefined;
let revoke = false;
let revoked = false;
let substitute = false;
let checks = 0;
const update: ClaudeProgressAuthority = {
  read: authority.read,
  async authorize(scope) {
    checks++;
    assert.equal(scope.task, task);
    assert.equal(scope.item, joined ? "Do the thing" : "work");
    assert.equal(scope.evidence, shown);
    assert.equal(scope.plan, target.plan);
    assert.equal(scope.complete, true);
    assert.equal(scope.head, head);
    assert.deepEqual(scope.receipt, receipt);
    if (scope.plan === "joined") {
      assert.equal(scope.recordHead, board);
      assert.equal(scope.board.operation.action, "tick");
      assert.equal(scope.board.operation.phaseVersion, phaseVersion);
      assert.deepEqual(scope.board.operation.expected.local?.claim.ref, own);
      assert.deepEqual(scope.board.holder, target.holder);
    } else {
      assert.deepEqual(scope.paths, [phasePath, overview]);
      assert.match(scope.version, /^[a-f0-9]{64}$/);
    }
    if (substitute) scope.evidence = "other";
    if (revoke && existsSync(join(state, "workspace.lock"))) revoked = true;
    return { ok: true, value: { scope, stageB, turn: "update-turn", approved: !revoked, unanswered: false } };
  },
};
const attempt = (op: Parameters<typeof runClaudePairedProgress>[0] = input) => runClaudePairedProgress(op, update, deps);
assert(!(await attempt({ ...input, receipt: { ...receipt, nonce: "other" } })).ok);
assert(!(await attempt({ ...input, task: joined ? "2.1" : "wo" })).ok);
assert.equal(checks, 0);
substitute = true;
assert(!(await attempt()).ok);
assert.equal(checks, 1);
substitute = false;
revoke = true;
assert(!(await attempt()).ok);
assert(revoked);
revoke = revoked = false;
assert.equal(run("ls-remote", "origin"), before);
assert.equal(run("status", "--porcelain"), "");
assert(!existsSync(file + ".ticks"));
assert.deepEqual(unwrap(await attempt()), { plan: target.plan, task, evidence: shown, complete: true });
assert.deepEqual([local(file + ".success"), local(file + ".claude"), local(mirror), remote("rev-parse", claim)], original);
assert.equal(remote("rev-parse", target.branch), head);
assert.equal(remote("rev-parse", "main"), target.main);
assert(!existsSync(file + ".handoff"));
assert(!existsSync(file + ".claude-note"));
const transfer = { cwd, generation, receipt, request: "handoff checkout 4" };
const note = "Checkout complete.\n";
const after = run("ls-remote", "origin");
assert(!(await attempt()).ok);
assert.equal(run("ls-remote", "origin"), after);
if (joined) {
  assert.equal(run("status", "--porcelain"), "");
  assert.equal(remote("rev-parse", RECORD_REF + "^"), board);
  const phase = JSON.parse(remote("show", RECORD_REF + ":" + phaseDoc));
  assert.equal(phase.handoff.note, "Previous.\n");
  assert.equal(phase.tasks[0].evidence, shown);
  assert.deepEqual(phase.tasks[0].doneBySession, { ref: own, host: target.holder.host });
  assert.equal(JSON.parse(remote("show", RECORD_REF + ":" + sessionDocPath(own))).mode, "execute");
} else {
  assert.equal(before, after);
  assert.equal(local(notePath), "Previous.\n");
  run("commit", "-am", "progress");
  const edit = { ...transfer, action: "file-note", note } as const;
  const ticks = local(file + ".ticks");
  writeFileSync(file + ".ticks", ticks.replace(proof, "other/file"));
  assert(!(await runClaudePairedHandoff(edit, authority, deps)).ok);
  writeFileSync(file + ".ticks", ticks);
  assert.equal(local(notePath), "Previous.\n");
  const edited = await runClaudePairedHandoff(edit, authority, deps);
  if (!edited.ok) throw Error(edited.reason);
  assert.equal(edited.value, true);
  run("commit", "-am", "note");
}
const result = await runClaudePairedHandoff(joined
  ? { ...transfer, action: "publish", note } : { ...transfer, action: "handoff" }, authority, deps);
if (!result.ok) throw Error(result.reason);
assert(result.value !== true && result.value.kind === "unopened");
if (joined) assert.deepEqual(result.value.opensAfter, ["5"]);
assert(!existsSync(mirror));
console.log("progress verified");
process.exit(0);
