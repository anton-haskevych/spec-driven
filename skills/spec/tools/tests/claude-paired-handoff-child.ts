import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import { systemAsyncRunner, systemRunner, type Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { runClaudePairedConfirm, type ClaudePickupAuthority } from "../runtime/claude/paired-confirm";
import type { ClaudePairedDeps } from "../runtime/claude/paired-entry";
import { inspectCandidate } from "../runtime/codex/candidate";
import { entryFile } from "../runtime/codex/managed-entry-intent";
import { installedPair } from "../runtime/codex/ownership-entry";
import { legacyClaudeRef } from "../sessions/own";
import { runActiveClaudeHandoff, runClaudePairedHandoff, type ActiveHandoffAuthority } from "../runtime/claude/paired-handoff";
import { liveSession } from "./factories";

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
const pid = process.ppid;
const start = "Thu Oct  1 22:53:33 2026";
let procStart = start;
function caller(sessionId = own.id) {
  mkdirSync(join(claudeHome, "sessions"), { recursive: true });
  const row = liveSession({ sessionId, cwd, pid, procStart, status: "busy" });
  writeFileSync(join(claudeHome, "sessions/caller.json"), JSON.stringify(row));
}
caller();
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
const generation = process.env.FIXTURE_GENERATION;
assert(generation);
const step = process.env.FIXTURE_STEP;
const installations = unwrap(installedPair({ cwd, runtime: "claude", revision, claudeRoot, codexRoot }));
const floor = JSON.stringify({ schemaVersion: 1, generation, installations, originKey: unwrap(claimOriginKey(git)) });
const path = join(state, "writer-floor.json");
type Decision = Extract<Awaited<ReturnType<ActiveHandoffAuthority["authorize"]>>, { ok: true }>["value"];
type Ready = Decision["stageB"];
const evidence = join(home, "ready.json");
const scenario = process.env.FIXTURE_SCENARIO;
const target = { spec: "checkout", phase: "4", branch: "feat/checkout", defaultBranch: "main", head: run("rev-parse", "HEAD"),
  docs: scenario === "branch" ? "branch" : "main" } as const;
const file = unwrap(entryFile(git, own, target));
if (step === "resume") {
  writeFileSync(path, floor);
  let pickup: Ready["pickup"] | undefined;
  const authority: ClaudePickupAuthority = { async read(scope) {
    if (scope.action === "resume") return { ok: true, value: { kind: "orientation", scope, turn: "orientation" } };
    pickup = { kind: "confirmed-resume", scope, completed: "orientation", turn: "resume-reply", approved: true, unanswered: false };
    return { ok: true, value: pickup };
  } };
  const input = { cwd, request, generation };
  assert.equal(unwrap(await runClaudePairedConfirm({ ...input, action: "resume" }, authority, deps)).kind, "orientation");
  const ready = unwrap(await runClaudePairedConfirm({ ...input, action: "confirm" }, authority, deps));
  assert(ready.kind === "ready" && pickup);
  assert.match(ready.pack, /Picked: Phase 4/);
  const orientation = readFileSync(file + ".claude", "utf8");
  writeFileSync(evidence, JSON.stringify({ pickup, receipt: ready.receipt, orientation } satisfies Ready));
} else {
  assert(step === "file-note" || step === "handoff" || step === "publish" || step === "reconcile");
  const stageB: Ready = JSON.parse(readFileSync(evidence, "utf8"));
  const { pickup, receipt } = stageB;
  const note = "Checkout complete. Verify the tests.\n";
  const input = { cwd, request, generation, receipt };
  const edit = { ...input, action: "file-note", note } as const;
  const publish = { ...input, action: "handoff" } as const;
  let change: ((decision: Decision) => void) | undefined;
  const authority: ActiveHandoffAuthority = {
    async authorize(scope) {
      assert.equal(scope.selectionId, scope.caller.selectionId);
      assert.notEqual(scope.selectionId, pickup.scope.receipt.selectionId);
      assert.equal(scope.note, note);
      assert.equal(scope.head, target.head);
      assert.equal(scope.path, "docs/specs/checkout/in-flight/phase-4.md");
      assert.deepEqual(scope.receipt, receipt);
      assert.equal(scope.request, request);
      if (scope.action === "handoff") {
        assert.deepEqual(scope.destination, { originKey: pickup.scope.confirmation.originKey, branch: target.branch,
          docs: scenario === "branch" ? target.branch : "main", release: true, endRegistration: scenario !== "branch" });
        assert.deepEqual(scope.history.commits, [{ sha: run("rev-parse", "HEAD^"), files: ["src/checkout.ts"] },
          { sha: target.head, files: [scope.path] }]);
      }
      const result: Decision = { scope, stageB: structuredClone(stageB), turn: step + "-turn", approved: true, unanswered: false };
      change?.(result);
      return { ok: true, value: result };
    },
  };
  const attempt = (op: Parameters<typeof runActiveClaudeHandoff>[0]) => runActiveClaudeHandoff(op, authority, deps);
  if (step === "publish" || step === "reconcile") {
    const { checkJoinedStep } = await import("./claude-paired-joined-child");
    await checkJoinedStep({ ...input, action: step, note }, stageB, deps, file, scenario, startTime => {
      procStart = startTime ?? start;
      caller();
    });
  } else if (step === "file-note") {
    if (scenario === "main") {
      // A missing init stream still fails on the original entry. It cannot opt into active capture.
      const streamed = await runClaudePairedHandoff(edit, {
        ...authority, async read(dir, source) {
          return { ok: true, value: { cwd: dir, source, state: "complete", sessions: [] } };
        },
      }, deps);
      assert(!streamed.ok);
      assert(!(await attempt({ ...edit, receipt: { ...receipt, nonce: "other" } })).ok);
      assert(!(await attempt({ ...edit, request: "resume checkout 4" })).ok);
      writeFileSync(file + ".claude", "b".repeat(64));
      assert(!(await attempt(edit)).ok);
      writeFileSync(file + ".claude", stageB.orientation);
      procStart = "Fri Oct  2 22:53:33 2026";
      caller();
      assert(!(await attempt(edit)).ok);
      procStart = start;
      caller();
      const before = run("ls-remote", "origin");
      const asset = join(claudeRoot, "skills/spec/tools/runtime/claude/paired-handoff.ts");
      const bytes = readFileSync(asset);
      for (const drift of ["inline", "disabled peer", "changed bytes", "changed generation", "other pickup"]) {
        let checked = false;
        change = decision => {
          checked = true;
          if (drift === "inline") listing.id = "spec-driven@inline";
          if (drift === "disabled peer") plugin.enabled = false;
          if (drift === "changed bytes") writeFileSync(asset, "// replaced");
          if (drift === "changed generation") writeFileSync(path, floor.replace(generation, crypto.randomUUID()));
          if (drift === "other pickup") decision.stageB.pickup.scope.codex.root = "/wrong";
        };
        assert(!(await attempt(edit)).ok, drift);
        assert(checked, drift);
        listing.id = id;
        plugin.enabled = true;
        writeFileSync(asset, bytes);
        writeFileSync(path, floor);
        assert(!existsSync(file + ".claude-note"));
      }
      change = undefined;
      assert.equal(run("ls-remote", "origin"), before);
      assert.equal(run("status", "--porcelain"), "");
    }
    const result = await attempt(edit);
    if (!result.ok) throw Error(result.reason);
    assert.equal(result.value, true);
  } else {
    if (scenario === "main") {
      const before = run("ls-remote", "origin");
      change = decision => { if (decision.scope.action === "handoff") decision.scope.destination.docs = "other"; };
      assert(!(await attempt(publish)).ok);
      change = decision => { decision.turn = pickup.turn; };
      assert(!(await attempt(publish)).ok);
      let revoked = false;
      change = decision => {
        if (existsSync(join(state, "workspace.lock"))) {
          revoked = true;
          decision.approved = false;
        }
      };
      assert(!(await attempt(publish)).ok);
      assert(revoked);
      change = undefined;
      assert(!existsSync(file + ".handoff"));
      assert.equal(run("ls-remote", "origin"), before);
    }
    const result = await attempt(publish);
    if (scenario === "interrupt") assert(!result.ok);
    else {
      if (!result.ok) throw Error(result.reason);
      assert(result.value !== true && result.value.kind === "unopened" && result.value.branch === target.branch);
    }
    assert(existsSync(file + ".handoff"));
    const after = run("ls-remote", "origin");
    assert(!(await attempt(publish)).ok);
    assert.equal(run("ls-remote", "origin"), after);
  }
}
assert.equal(readFileSync(path, "utf8"), floor);
console.log(step + " verified");
process.exit(0);
