import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { CLAIM_REFS } from "../claims/remote-payload";
import type { WorkerReservation } from "../crew/worker-ownership";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { interactiveFile, type PendingInteractiveLaunch } from "../launch/managed-terminal-state";
import { prBranch } from "../plan/docs/pr-doc";
import { blobVersion } from "../record/document";
import { RECORD_REF } from "../record/layout";
import { outboxDir, queueIntent } from "../record/outbox";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { NativeWorkspace } from "../runtime/codex/managed";
import { discoverWriterPair, type WriterSourceEvidence } from "../runtime/codex/writer-pair";
import { managedWriterPort } from "../runtime/codex/writer-project";
import { sessionKey } from "../runtime/identity";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { sessionDoc } from "./record-factories";
import { claimDocument, runtimeSession } from "./runtime-claim-factories";
import { stubRunner, type CannedRuns } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const own = { source: LOCAL_CODEX, id: "same" };
const peer = { source: CLAUDE_CODE_SOURCE, id: "same" };
const holder = { host: hostname(), user: "owner" };
const tip = "a".repeat(40);
const refs = ["git", "ls-remote", "--refs", "origin"];
const claims = CLAIM_REFS + "/*";
const worktrees = ["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"];
let tree: Tree, cwd: string, common: string, other: string, hidden: string;
beforeEach(() => {
  tree = createTree("writer-project-");
  const root = realpathSync(tree.root);
  cwd = join(root, "repo");
  common = join(cwd, ".git");
  hidden = join(root, "hidden");
  other = join(root, "repo-other");
  mkdirSync(common, { recursive: true });
  mkdirSync(hidden);
  mkdirSync(other);
});
afterEach(() => tree.cleanup());

function fixture(extra: CannedRuns = []) {
  const block = (path: string, branch: string) => "worktree " + path + "\0HEAD " + tip + "\0branch refs/heads/" + branch + "\0\0";
  const runner = stubRunner([
    ...extra, [worktrees, { stdout: block(cwd, "main") + block(hidden, "spec-driven/resolve-docs-tmp") }],
    [["git", "remote", "get-url"], { stdout: "https://example.test/project\n" }],
    [["git", "remote"], { stdout: "origin\n" }], [["git", "config", "--name-only"], { code: 1 }],
    [[...refs, claims, RECORD_REF], {}], [[...refs, claims], {}], [[...refs, RECORD_REF], {}],
  ]);
  const snapshot = {
    coverage: [own, peer].map(({ source }) => ({ source, state: "complete" as const })),
    sessions: [runtimeSession(own, { cwd }), runtimeSession(peer, { cwd: other })],
  };
  const processes = new Map([[sessionKey(peer), { pid: 12, procStart: "then" }]]);
  const current: NativeWorkspace = { snapshot: structuredClone(snapshot), startDirs: new Map([[sessionKey(peer), other]]), claudeProcesses: processes };
  const deps = { runner, async sessions() {
    return { ok: true as const, value: { own, common, holder, initial: snapshot, initialClaudeProcesses: processes,
      refreshWorkspace: async () => ({ ok: true as const, value: current }),
      refreshSessions: async () => ({ ok: true as const, value: snapshot }),
    } };
  } };
  async function read() {
    const port = managedWriterPort(async () => { throw Error("unused"); }, deps);
    await port.sessions(cwd, "codex");
    return port.readProject(cwd, own, snapshot, new AbortController().signal);
  }
  return { read, deps, current, runner };
}

test("the full Git inventory and physical Claude start directories reach writer scope", async () => {
  const f = fixture();
  const alias = join(other, "alias");
  symlinkSync(hidden, alias);
  f.current.startDirs = new Map([[sessionKey(peer), alias]]);
  const result = await f.read();
  if (!result.ok) throw Error(result.reason);
  expect(result.value.protectedWorkspaces.map(w => w.path)).toEqual([cwd, hidden]);
  expect(result.value.physicalDirectories.get(alias)).toBe(hidden);
  expect(result.value.localJobs).toEqual([]);
});

test("failed reads and divergent native observations cannot certify an empty project", async () => {
  for (const call of [worktrees, [...refs, claims], [...refs, RECORD_REF], [...refs, claims, RECORD_REF]]) {
    expect((await fixture([[call, { code: 1 }]]).read()).ok).toBeFalse();
  }
  const f = fixture();
  f.current.snapshot.sessions[1]!.cwd = hidden;
  expect((await f.read()).ok).toBeFalse();
  const incomplete = fixture();
  incomplete.current.snapshot.coverage = [{ source: peer.source, state: "unavailable", reason: "offline" }];
  expect((await incomplete.read()).ok).toBeFalse();
  const missing = fixture();
  missing.current.startDirs = new Map([[sessionKey(peer), join(other, "gone")]]);
  expect((await missing.read()).ok).toBeFalse();
});

function board(doc: unknown, changed = false): CannedRuns {
  const text = JSON.stringify(doc), blob = blobVersion(text);
  const stdout = tip + "\t" + RECORD_REF + "\n";
  const read = ["git", "--no-replace-objects"];
  return [
    [[...refs, RECORD_REF], { stdout }], [[...refs, claims, RECORD_REF], { stdout: changed ? "" : stdout }],
    [[...read, "fetch"], {}], [[...read, "cat-file", "-t", tip], { stdout: "commit\n" }],
    [[...read, "ls-tree"], { stdout: "100644 blob " + blob + "\t" + sessionDocPath(peer) + "\0" }],
    [[...read, "cat-file", "--batch"], { stdout: blob + " blob " + Buffer.byteLength(text) + "\n" + text + "\n" }],
  ];
}

test("a live idle registration cannot age out, and a changed or unreadable record blocks admission", async () => {
  const doc = sessionDoc({ ref: peer, host: holder.host, lastWriteAt: "2020-01-01T00:00:00Z" });
  const result = await fixture(board(doc)).read();
  if (!result.ok) throw Error(result.reason);
  expect(result.value.activeRegistrations).toContainEqual({ host: holder.host, ref: peer });
  expect((await fixture(board(doc, true)).read()).ok).toBeFalse();
  for (const invalid of [null, { ...doc, ref: own }, { ...doc, host: " other " }, { ...doc, version: 2 }, { ...doc, lastWriteAt: "invalid" }]) {
    expect((await fixture(board(invalid)).read()).ok).toBeFalse();
  }
});

test("only complete matched origin claim advertisements count", async () => {
  const stdout = tip + "\t" + CLAIM_REFS + "/alpha/1\n";
  const body = "tree " + tip + "\n\n" + JSON.stringify({ ...claimDocument({ ref: peer }).record, holder }) + "\n";
  const remote: CannedRuns = [
    [[...refs, claims, RECORD_REF], { stdout }], [[...refs, claims], { stdout }],
    [["git", "fetch", "-q", "--stdin"], {}],
    [["git", "--no-replace-objects", "cat-file", "--batch"],
      { stdout: tip + " commit " + Buffer.byteLength(body) + "\n" + body + "\n" }],
  ];
  const result = await fixture(remote).read();
  if (!result.ok) throw Error(result.reason);
  expect(result.value.remoteDocuments).toMatchObject([{ holder, sha: tip, document: { claim: { ref: peer } } }]);
  expect((await fixture([[["git", "fetch"], { code: 1 }], ...remote]).read()).ok).toBeFalse();
  expect((await fixture([[[...refs, claims, RECORD_REF], {}], ...remote]).read()).ok).toBeFalse();
});

test("a local claim arriving between observations overrides native exclusion of a moved idle chat", async () => {
  const { deps } = fixture();
  const codex = realpathSync(join(import.meta.dir, "../../../.."));
  const claude = join(other, "plugin");
  copyCandidateFiles(claude);
  const candidate = inspectCandidate(claude);
  if (!candidate.ok) throw Error(candidate.reason);
  const { revision, version } = candidate.value;
  let observations = 0;
  const run = (change: boolean) => discoverWriterPair(cwd, "codex", managedWriterPort(async (_, source) => {
    const local = source.runtime === "codex";
    const root = local ? codex : claude;
    if (local && change && ++observations === 2)
      tree.write("repo/.git/spec-board/claims/alpha#1.json", JSON.stringify(claimDocument({ ref: peer }).record));
    const value: WriterSourceEvidence = { source, cwd, state: "complete",
      installations: [{ id: "spec-driven@trial", root, version, enabled: true }],
      sessions: local ? [{ ref: own, cwd, loaded: [{ kind: "codex-skill", path: join(root, "skills/spec/SKILL.md"), revisionAtLoad: revision }] }]
        : [{ ref: peer, cwd: other, loaded: "not-participating" }],
    };
    return { ok: true, value };
  }, deps));
  expect((await run(false)).ok).toBeTrue();
  expect((await run(true)).ok).toBeFalse();
  expect(observations).toBe(2);
});

const revision = "sha256:" + "a".repeat(64);

test("an observed pending launch retains its actual root, while an unknown launch holds admission", async () => {
  const state = join(common, "spec-board");
  const branch = prBranch("alpha", "A");
  const target: PendingInteractiveLaunch["target"] = {
    mode: "execute", spec: "alpha", phase: "1", group: "A", branch, cwd, commit: tip,
    installation: { source: peer.source, root: other, version: "1.0.0", revision, skill: join(other, "skills/spec/SKILL.md") },
  };
  const pending: PendingInteractiveLaunch = { schemaVersion: 1, id: crypto.randomUUID(), target };
  mkdirSync(join(state, "interactive"), { recursive: true });
  const write = () => writeFileSync(interactiveFile(state, branch), JSON.stringify(pending));
  write();
  expect((await fixture().read()).ok).toBeFalse();
  pending.observed = { ref: peer, firstTurn: "first" };
  write();
  expect(await fixture().read()).toMatchObject({ ok: true, value: { localJobs: [peer] } });
});

test("unresolved worker starts and foreign reservations cannot supply local identities", async () => {
  const reservation: WorkerReservation = {
    repository: common, run: "board", generation: "one", launchKey: "dispatch", slot: 1,
    source: peer.source, machine: holder.host, user: holder.user, cwd: other, revision,
    target: { kind: "execute", spec: "alpha", id: "1" },
  };
  const write = (worker: unknown) => tree.write("repo/.git/spec-board/crew/reservations.json",
    JSON.stringify({ schemaVersion: 1, workers: [worker] }));
  write({ state: "starting", reservation });
  expect((await fixture().read()).ok).toBeFalse();
  const worker = { state: "owned", handle: { reservation, session: peer, turn: "first" } };
  write(worker);
  expect(await fixture().read()).toMatchObject({ ok: true, value: { localJobs: [peer] } });
  reservation.machine = "other-" + holder.host;
  write(worker);
  expect((await fixture().read()).ok).toBeFalse();
});

test("outbox evidence retains source-qualified owners and preserves legacy Claude identity", async () => {
  queueIntent(outboxDir(common), { command: "note", session: own.id, actor: { ref: own, host: holder.host }, args: { by: own.id } }, new Date());
  queueIntent(outboxDir(common), { command: "note", session: peer.id, args: { by: peer.id } }, new Date());
  expect(await fixture().read()).toMatchObject({ ok: true, value: { localJobs: [own, peer] } });
  tree.write("repo/.git/spec-board/outbox/3.json", "{}");
  expect((await fixture().read()).ok).toBeFalse();
});

test.each(["claims/alpha#1.json.lock", "crew/run.md", "page/request.json", "prune/pending", "outbox/entry.tmp", "interactive/invalid.json"])(
  "unverified local operation %s cannot be dropped", async (file) => {
    tree.write("repo/.git/spec-board/" + file, "unresolved");
    expect((await fixture().read()).ok).toBeFalse();
  },
);
