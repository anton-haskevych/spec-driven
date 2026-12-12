import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { sessionKey } from "../runtime/identity";
import { observeTrees, verifyTreeState, type ManagedTarget, type ManagedTreeDeps, type ManagedTreeObservation } from "../trees/managed-state";
import { loadProtectedWorkspaces, type Workspace } from "../workspaces/list";
import { phaseEdges, phaseState } from "./factories";
import { claimant, claimDocument, otherCodexSource, runtimeSession } from "./runtime-claim-factories";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let project: string;
let target: ManagedTarget;
const head = "a".repeat(40);
const branch = "feat/alpha-pr-a";
const sources = [claimant.source, otherCodexSource];
const complete = { source: claimant.source, state: "complete" } as const;
const absent = { source: otherCodexSource, state: "verified-absent" } as const;

beforeEach(() => {
  tree = createTree();
  project = realpathSync(tree.root);
  target = { branch, path: join(project, "linked\ncheckout"), head, base: { url: "origin", branch: "main", head } };
  mkdirSync(target.path);
  symlinkSync(target.path, join(project, "alias"));
});
afterEach(() => tree.cleanup());

function observation(): ManagedTreeObservation {
  const main: Workspace = { path: project, branch: "main", head, detached: false, locked: false, prunable: false, isMain: true };
  const phase = phaseState({ edges: phaseEdges({ pr: "A" }) });
  return {
    currentPath: project, base: { branch: "main", sha: head, date: "now", fetch: { ok: true, value: undefined } },
    snapshot: { sessions: [runtimeSession(claimant, { cwd: project })], coverage: [complete, absent] },
    startDirs: new Map([[sessionKey(claimant), null]]),
    local: [], remote: [], documents: [], remoteDocuments: [],
    worktrees: [main, { ...main, path: target.path, branch, isMain: false }],
    baseStates: new Map([["alpha", { spec: { name: "alpha", dir: project }, hasProgress: true, phases: [phase], inFlight: [] }]]),
  };
}

function raw() {
  return observation().worktrees.map((t) => "worktree " + t.path + "\0HEAD " + t.head + "\0branch refs/heads/" + t.branch + "\0\0").join("");
}

function runner(stdout: string) {
  return gitStub({ commonDir: join(project, ".git"), answers: [
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"], { stdout }],
  ] });
}

function verify(overrides: Partial<ManagedTreeObservation> = {}) {
  const plan = { ...observation(), ...overrides };
  const deps: ManagedTreeDeps = {
    runner: runner(raw()), home: project, own: claimant, sources,
    verifyWriter: (verifyLease) => verifyLease(), read: async () => ({ ok: true, value: plan }),
    refreshSessions: async () => ({ ok: true, value: plan }),
  };
  return verifyTreeState(project, target, plan, { deps, creating: false });
}

test("a changed writer cannot start a managed read even while holding the lease", async () => {
  let reads = 0;
  const changed = { ok: false, reason: "writer changed" } as const;
  const result = await observeTrees({
    runner: runner(raw()), home: project, own: claimant, sources,
    verifyWriter: () => changed,
    async refreshSessions() { throw Error("unexpected refresh"); },
    async read() {
      reads++;
      return { ok: true, value: observation() };
    },
  }, () => ({ ok: true, value: true }));
  expect(result).toEqual(changed);
  expect(reads).toBe(0);
});

test("strict inventory supports embedded newlines but rejects truncation, repeated paths, bare and unknown records", () => {
  expect(verify().ok).toBeTrue();
  const listing = raw();
  for (const invalid of [
    listing.slice(0, -1), listing + listing, listing + "worktree " + project + "\0bare\0\0",
    listing.replace("HEAD ", "unexpected "), listing.replace("\0\0", "\0future\0\0"),
  ]) {
    expect(loadProtectedWorkspaces(gitAt(project, runner(invalid))).ok).toBeFalse();
  }
});

test("unknown, duplicate, absent or unresolved observations cannot free a workspace", () => {
  const { snapshot } = observation();
  for (const coverage of [
    [complete], [complete, complete], [absent, { ...complete, state: "verified-absent" } as const],
    [complete, { ...absent, state: "unavailable", reason: "offline" } as const],
  ]) {
    expect(verify({ snapshot: { ...snapshot, coverage } }).ok).toBeFalse();
  }
  expect(verify({ snapshot: { ...snapshot, sessions: [] } }).ok).toBeFalse();
  expect(verify({ snapshot: { ...snapshot, sessions: [...snapshot.sessions, ...snapshot.sessions] } }).ok).toBeFalse();
  expect(verify({ startDirs: new Map() }).ok).toBeFalse();
  expect(verify({ startDirs: new Map([[sessionKey(claimant), join(project, "missing")]]) }).ok).toBeFalse();
  expect(verify({ remoteDocuments: undefined }).ok).toBeFalse();
  expect(verify({ baseStates: new Map() }).ok).toBeFalse();
});

test("stale board evidence cannot establish that no work is parked on the selected base", () => {
  const { base } = observation();
  for (const change of [
    { currentPath: target.path }, { base: { ...base, sha: "b".repeat(40) } }, { base: { ...base, branch: "other" } },
    { base: { ...base, fetch: "local" as const } }, { base: { ...base, fetch: { ok: false as const, reason: "offline" } } },
  ]) expect(verify(change).ok).toBeFalse();
});

test("an occupied cwd is decisive even when another session's launch folder is unknown", () => {
  const { snapshot } = observation();
  const other = runtimeSession({ source: otherCodexSource, id: claimant.id }, { cwd: join(project, "alias") });
  const coverage = [complete, { source: otherCodexSource, state: "complete" as const }];
  expect(verify({ startDirs: new Map(), snapshot: { coverage, sessions: [...snapshot.sessions, other] } }))
    .toEqual({ ok: false, reason: "session occupies this workspace" });
});

test("a displaced local document and another machine's namesake still protect the selected PR group", () => {
  const document = claimDocument({ workspace: "/remote/work" });
  const remote = { document, holder: { host: "other", user: "Robin" }, sha: head };
  expect(verify({ remoteDocuments: [remote] })).toMatchObject({ ok: false, reason: expect.stringContaining("origin claim") });
  const alias = claimDocument({ spec: "beta", workspace: join(project, "alias") });
  expect(verify({ documents: [alias] })).toMatchObject({ ok: false, reason: expect.stringContaining("local claim") });
});

test("unanswered parked work survives without an active session in the checkout", () => {
  const baseStates = observation().baseStates;
  const state = baseStates.get("alpha");
  if (!state) throw Error("missing fixture");
  state.inFlight = [{ file: "in-flight/phase-1.md", text: "## Needs you\n- Parked now: Resume?\n" }];
  expect(verify({ baseStates })).toEqual({ ok: false, reason: "parked work" });
});
