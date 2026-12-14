import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { InteractiveTarget } from "../launch/interactive";
import { interactiveFile, pendingInteractiveLaunches, reserveInteractiveLaunch, verifyNoPendingLaunch } from "../launch/managed-terminal-state";
import { reconcileInteractiveLaunch, type TerminalReader, type TerminalReceipt } from "../launch/terminal-reconcile";
import { sessionKey } from "../runtime/identity";
import type { RuntimeSession, SessionSnapshot } from "../runtime/sessions";
import type { VerifyLease } from "../workspaces/coordination";
import { claimant, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

function fixture(branch = "feat/alpha-pr-a") {
  const dir = realpathSync(tree.root);
  const project = join(dir, "project");
  const commonDir = join(project, ".git");
  const state = join(commonDir, "spec-board");
  const cwd = join(dir, "alpha");
  mkdirSync(state, { recursive: true });
  mkdirSync(join(cwd, "nested"), { recursive: true });
  const target: InteractiveTarget = {
    mode: "resume", spec: "alpha", phase: "1a", group: "A", branch: "feat/alpha-pr-a", cwd, commit: "a".repeat(40),
    installation: { source: codexSource, root: "/package", skill: "/package/skills/spec/SKILL.md",
      version: "2.0.0", revision: "sha256:" + "c".repeat(64) },
  };
  const reserve = () => reserveInteractiveLaunch(state, target, () => ({ ok: true, value: true }));
  const saved = reserve();
  if (!saved.ok) throw Error(saved.reason);
  const { id } = saved.value;
  const file = interactiveFile(state, target.branch);
  const before = readFileSync(file, "utf8");
  const block = (path: string, branch: string) => ["worktree " + path, "HEAD " + target.commit, "branch refs/heads/" + branch, "", ""].join("\0");
  const runner = gitStub({ commonDir, answers: [
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"], { stdout: block(project, "main") + block(cwd, branch) }],
  ] });
  const sources = [codexSource, claudeSource];
  const own = runtimeSession(claimant, { cwd: project });
  const root = { ref: { source: codexSource, id: "successor" }, firstTurn: "one" };
  const successor = runtimeSession(root.ref, { cwd });
  const snapshot: SessionSnapshot = { sessions: [own], coverage: sources.map(source => ({ source, state: "complete" })) };
  const startDirs = new Map<string, string | null>([[sessionKey(claimant), project]]);
  const add = (session: RuntimeSession, start: string | null = session.cwd) => {
    snapshot.sessions = [own, session];
    startDirs.set(sessionKey(session.ref), start);
  };
  const workspace = { own: claimant, sources, runner, verifyWriter: (verify: VerifyLease) => verify(),
    refreshSessions: async () => ({ ok: true as const, value: { snapshot, startDirs } }) };
  const attempt = { id, target };
  const proof = { ...attempt, kind: "fresh-root" as const, state: "live" as const, root };
  const rejected = { ...attempt, kind: "not-created" as const };
  const reconcile = (read: TerminalReader["read"]) => reconcileInteractiveLaunch(project, attempt, {
    workspace, terminal: { source: codexSource, read },
  });
  const reply = (...receipts: TerminalReceipt[]) => reconcile(async () => ({ ok: true, value: receipts }));
  return { workspace, project, target, state, file, before, reserve, snapshot, startDirs, add,
    root, successor, proof, rejected, reconcile, reply };
}

test("no match, multiple matches, missing readers or lost replies keep the original attempt", async () => {
  const { file, before, proof, rejected, reply, reconcile, reserve } = fixture();
  expect((await reply()).ok).toBeFalse();
  expect(await reply(proof, rejected)).toMatchObject({ ok: false, reason: expect.stringContaining("ambiguous") });
  expect((await reconcile(async () => { throw Error("lost reply"); })).ok).toBeFalse();
  expect((await reconcile(async () => ({ ok: false, reason: "offline" }))).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(before);
  expect(reserve().ok).toBeFalse();
  expect(await reply(rejected)).toEqual({ ok: true, value: { kind: "not-created" } });
  expect(reserve().ok).toBeTrue();
  expect((await reply(rejected)).ok).toBeFalse();
});

test("the observed root and request must match, including first turn, source and loaded revision", async () => {
  const { add, successor, root, target, reply, proof, file, before } = fixture();
  add(successor);
  for (const mismatch of [
    { ...proof, id: crypto.randomUUID() }, { ...proof, target: { ...target, phase: "2" } },
    { ...proof, target: { ...target, installation: { ...target.installation, revision: "sha256:" + "a".repeat(64) } } },
    { ...proof, root: { ...root, firstTurn: "" } }, { ...proof, root: { ...root, ref: claimant } },
    { ...proof, root: { ...root, ref: { ...root.ref, source: otherCodexSource } } },
  ]) expect((await reply(mismatch)).ok).toBeFalse();
  for (const partial of [{ parent: claimant }, { continuation: claimant }, { status: "shell" as const }, { cwd: join(target.cwd, "nested") }]) {
    add({ ...successor, ...partial });
    expect((await reply(proof)).ok).toBeFalse();
  }
  expect(readFileSync(file, "utf8")).toBe(before);
});

test("after restart the original verified identity cannot be replaced, denied or closed while occupied", async () => {
  const { proof, root, successor, add, snapshot, reply, rejected, file } = fixture();
  add(successor);
  const outcome = { ok: true, value: { kind: "observed", root, status: "idle" } } as const;
  expect(await reply(proof)).toEqual(outcome);
  expect(await reply(proof)).toEqual(outcome);
  const pinned = readFileSync(file, "utf8");
  const closed = { ...proof, state: "closed" as const };
  expect((await reply(closed)).ok).toBeFalse();
  snapshot.sessions = snapshot.sessions.slice(0, 1);
  expect((await reply(proof)).ok).toBeFalse();
  expect((await reply(rejected)).ok).toBeFalse();
  expect((await reply({ ...closed, root: { ...root, firstTurn: "two" } })).ok).toBeFalse();
  expect((await reply({ ...closed, root: { ...root, ref: { ...root.ref, id: "other" } } })).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(pinned);
});

test("a namesake on another host, aliased start and missing source evidence hold the checkout", async () => {
  const { file, before, target, project, proof, rejected, successor, add, snapshot, reply, startDirs } = fixture();
  const alias = join(project, "alias");
  symlinkSync(target.cwd, alias);
  const other = { ...successor, ref: { ...successor.ref, source: claudeSource } };
  add(other);
  expect(await reply(proof)).toMatchObject({ ok: false, reason: expect.stringContaining("busy") });
  add({ ...other, cwd: project }, join(alias, "nested"));
  expect((await reply(rejected)).ok).toBeFalse();
  startDirs.delete(sessionKey(other.ref));
  expect((await reply(rejected)).ok).toBeFalse();
  snapshot.sessions = snapshot.sessions.slice(0, 1);
  snapshot.coverage = snapshot.coverage.slice(0, 1);
  expect((await reply(rejected)).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(before);
});

test("replaced lease or pending receipt survives an outstanding read", async () => {
  const { state, file, before, rejected, reconcile } = fixture();
  for (const path of [file, join(state, "workspace.lock")]) {
    expect((await reconcile(async () => {
      writeFileSync(path, "successor");
      return { ok: true, value: [rejected] };
    })).ok).toBeFalse();
    expect(readFileSync(path, "utf8")).toBe("successor");
    writeFileSync(file, before);
  }
});

test("a different checkout assignment cannot retire the pending attempt", async () => {
  const { file, before, reply, rejected } = fixture("feat/other");
  expect((await reply(rejected)).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(before);
});

test("writer authority is rechecked after the receipt arrives", async () => {
  const { workspace, before, file, reconcile, rejected } = fixture();
  expect((await reconcile(async () => {
    workspace.verifyWriter = () => ({ ok: false, reason: "writer changed" });
    return { ok: true, value: [rejected] };
  })).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(before);
});

test("the guard protects only overlapping paths and branches, unless storage is ambiguous", () => {
  const { file, before, state, target, project } = fixture();
  const alias = join(project, "alias");
  symlinkSync(target.cwd, alias);
  const free = (path: string, branch = "feat/beta") => verifyNoPendingLaunch(state, { path, branch }).ok;
  expect(free(project)).toBeTrue();
  expect(free(project, target.branch)).toBeFalse();
  expect(free(target.cwd)).toBeFalse();
  expect(free(join(alias, "nested"))).toBeFalse();
  for (const malformed of [before.replace('"schemaVersion":1', '"schemaVersion":2'), before + "\n",
    before.replace('"runtime":"codex"', '"runtime":"unknown"'), before.replace("feat/alpha", "feat/beta")]) {
    writeFileSync(file, malformed);
    expect(pendingInteractiveLaunches(state).ok).toBeFalse();
    expect(free(project)).toBeFalse();
  }
});
