import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import { withPark } from "../core/park";
import type { Result } from "../core/result";
import { systemAsyncRunner, systemRunner, type Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { RECORD_REF } from "../record/layout";
import { runClaudePairedConfirm, type ClaudePickupAuthority } from "../runtime/claude/paired-confirm";
import { runClaudePairedContext } from "../runtime/claude/paired-context";
import type { ClaudePairedDeps } from "../runtime/claude/paired-entry";
import { inspectCandidate } from "../runtime/codex/candidate";
import { entryFile, successFile } from "../runtime/codex/managed-entry-intent";
import { installedPair } from "../runtime/codex/ownership-entry";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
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
if (step === "orient") writeFileSync(path, floor);
assert.equal(readFileSync(path, "utf8"), floor);
const input = { cwd, request, generation };
const resume = { ...input, action: "resume" } as const;
const confirm = { ...input, action: "confirm" } as const;
let turn = "orientation-turn";
let completed = turn;
let unanswered = false;
let onRead: (() => void) | undefined;
const authority: ClaudePickupAuthority = { async read(scope) {
  onRead?.();
  return scope.action === "resume" ? { ok: true, value: { kind: "orientation", scope, turn } }
    : { ok: true, value: { kind: "confirmed-resume", completed, scope, turn, approved: true, unanswered } };
} };
const pickup = (op: Parameters<typeof runClaudePairedConfirm>[0]) => runClaudePairedConfirm(op, authority, deps);
const target = { spec: "checkout", phase: "4", branch: "feat/checkout", defaultBranch: "main", head: run("rev-parse", "HEAD"), docs: "main" } as const;
const file = unwrap(entryFile(git, own, target));
const mirror = join(state, "claims/checkout#4.json");
const refs = () => run("ls-remote", "origin");
const before = refs();
async function blocked(op = confirm) {
  const result = await pickup(op);
  assert(!result.ok && !("value" in result));
  assert(!existsSync(mirror) && !existsSync(successFile(file)) && !existsSync(join(state, "workspace.lock")));
  assert.equal(refs(), before);
}

if (step === "orient") {
  const pack = unwrap(await runClaudePairedContext(input, deps));
  await blocked();
  assert(!existsSync(file));
  const oriented = unwrap(await pickup(resume));
  assert.deepEqual(oriented, { kind: "orientation", pack });
  assert.match(pack, /Stage A for Phase 4/);
  assert.doesNotMatch(pack, /Picked:/);
  assert(existsSync(file) && !existsSync(successFile(file)));
  await blocked();
  turn = "new-turn";
  completed = "different-orientation";
  await blocked();
  completed = "orientation-turn";
  unanswered = true;
  await blocked();
  unanswered = false;
} else {
  assert.equal(step, "confirm");
  turn = "confirmed-turn";
  const original = readFileSync(file, "utf8");
  caller("replacement");
  await blocked();
  procStart = "Fri Oct  2 22:53:33 2026";
  caller();
  await blocked();
  procStart = start;
  caller();
  await blocked({ ...confirm, generation: crypto.randomUUID() });
  await blocked({ ...confirm, request: "resume checkout 4" });
  run("checkout", "-q", "--detach", "HEAD");
  await blocked();
  run("checkout", "-q", target.branch);
  const note = join(cwd, "docs/specs/checkout/in-flight.md");
  writeFileSync(note, "New information in an ignored file.");
  assert.equal(run("status", "--porcelain"), "");
  const ignored = await runClaudePairedContext(input, deps);
  assert(!ignored.ok && ignored.reason.includes("not committed"));
  assert.doesNotMatch(JSON.stringify(ignored), /New information/);
  await blocked();
  writeFileSync(note, withPark("Earlier note", "4", { parkedAt: "2026-12-11", question: "Which direction?" }));
  assert.deepEqual(await pickup(confirm), { ok: false, reason: "parked launch work" });
  unlinkSync(note);
  onRead = () => caller("replacement");
  await blocked();
  caller();
  let revoked = false;
  onRead = () => {
    if (existsSync(join(state, "workspace.lock"))) revoked = unanswered = true;
  };
  await blocked();
  assert(revoked);
  onRead = undefined;
  unanswered = false;
  assert.equal(readFileSync(file, "utf8"), original);
  const ready = unwrap(await pickup(confirm));
  assert(ready.kind === "ready");
  assert.match(ready.pack, /Picked: Phase 4 .*confirmed resume/);
  assert.match(ready.pack, /Continue the fourth phase/);
  const registration = ready.receipt.registration;
  assert(registration.kind === "registered");
  assert.equal(run("ls-remote", "origin", RECORD_REF), registration.sha + "\t" + RECORD_REF);
  const doc = JSON.parse(run("show", registration.sha + ":" + sessionDocPath(own)));
  assert.deepEqual(doc.ref, own);
  assert.equal(doc.mode, "execute");
  const local = JSON.parse(readFileSync(mirror, "utf8"));
  assert.deepEqual(local.ref, own);
  const claim = claimRef("checkout", "4");
  assert.equal(run("ls-remote", "origin", claim), local.originClaimSha + "\t" + claim);
  assert.equal(JSON.parse(readFileSync(successFile(file), "utf8")).nonce, ready.receipt.nonce);
  const held = refs();
  assert(!(await pickup(confirm)).ok);
  assert.equal(refs(), held);
}
assert.equal(readFileSync(path, "utf8"), floor);
console.log(step + " verified");
process.exit(0);
