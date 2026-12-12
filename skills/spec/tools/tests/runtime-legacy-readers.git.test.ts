import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { payloadCommit } from "../claims/remote";
import { claimRef } from "../claims/remote-payload";
import { gitAt, gitCommonDir } from "../core/git";
import { META_PATH, RECORD_LAYOUT, RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { inspectCandidate } from "../runtime/codex/candidate";
import { legacyWriterRefusal } from "../runtime/legacy-writer";
import { verifyPilotWorkspace } from "../runtime/pilot-workspace";
import type { SessionSnapshot } from "../runtime/sessions";
import { activateWriter, rollbackWriter, verifyWriter, type WriterTransitionContext } from "../runtime/writer-contract";
import { sessionDocPath } from "../sessions/session-doc";
import { withWorkspaceLease } from "../workspaces/coordination";
import { loadWorkspaces } from "../workspaces/list";
import { claimStatus, isStale, type ClaimContext } from "./fixtures/runtime-2.51.0/claims/rules";
import { loadClaims, releaseClaims, takeClaim } from "./fixtures/runtime-2.51.0/claims/store";
import { findPrunable } from "./fixtures/runtime-2.51.0/trees/prune";
import { claim } from "./factories";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { phaseDoc, sessionDoc, task } from "./record-factories";
import { claimant, claimDocument, claudeSource, codexSource, runtimeSession } from "./runtime-claim-factories";
import { cannedGh } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const fixtureDir = join(import.meta.dir, "fixtures/runtime-2.51.0");
interface Manifest { revision: string; files: { path: string; sha256: string; imports: { original: string; relocated: string }[] }[] }
const manifest: Manifest = await Bun.file(join(fixtureDir, "manifest.json")).json();
let tree: Tree | undefined;
let repo: TestRepo | undefined;
afterEach(() => { repo?.cleanup(); tree?.cleanup(); repo = undefined; tree = undefined; });

describe("actual 2.51.0 reader compatibility evidence", () => {
  test("historical source matches 22e7ec7 byte-for-byte after reversing import relocation", async () => {
    expect(manifest.revision).toBe("22e7ec7b6aae89c4a13c299e1dff024a26a1d1bc");
    for (const file of manifest.files) {
      let source = await Bun.file(join(fixtureDir, file.path)).text();
      for (const entry of file.imports) source = source.replaceAll(`from "${entry.relocated}"`, `from "${entry.original}"`);
      expect(Bun.CryptoHasher.hash("sha256", source, "hex")).toBe(file.sha256);
    }
  });

  test("additive runtime fields cannot stop an old reader taking over an invisible Codex claim", () => {
    tree = createTree();
    const held = claim({ sessionId: "codex-thread", workspace: "/work/occupied" });
    tree.write("claims/alpha#1.json", JSON.stringify({ ...held, schemaVersion: 2, runtime: "codex", source: "native-daemon" }));
    const loaded = loadClaims(join(tree.root, "claims")).claims[0];
    expect(loaded).toEqual(held);
    if (!loaded) throw new Error("fixture claim missing");
    const context: ClaimContext = { sessions: { ok: true, value: [] }, worktrees: new Set([held.workspace]), baseStates: new Map() };
    expect(claimStatus(loaded, context)).toBe("closed");
    const incoming = claim({ sessionId: "old-claude" });
    expect(takeClaim(join(tree.root, "claims"), incoming, (existing) => isStale(claimStatus(existing, context)))).toMatchObject({ kind: "took-over", from: held });
  });

  test("equal naked IDs from different sources are already-yours and can release the wrong claim", () => {
    tree = createTree();
    const held = claim({ sessionId: "same-native-id" });
    tree.write("claims/alpha#1.json", JSON.stringify({ ...held, runtime: "codex", source: "different-source" }));
    expect(takeClaim(join(tree.root, "claims"), held, () => false)).toEqual({ kind: "already-yours" });
    expect(releaseClaims(join(tree.root, "claims"), "same-native-id", "alpha")).toEqual([held]);
  });

  test("old prune cannot see Codex without a recognized claim; a closed pending claim still protects the tree", async () => {
    repo = repoWithOrigin("legacy-reader-");
    tree = createTree("legacy-claude-");
    mkdirSync(join(tree.root, "sessions"));
    const occupied = repo.addWorktree("occupied", "feat/codex");
    const workspace = realpathSync(occupied.dir);
    const deps = {
      runner: isolatedRunner, asyncRunner: cannedGh(isolatedAsyncRunner, [[["gh", "pr", "list"], { stdout: "[]" }]]),
      claudeHome: tree.root, env: {},
    };
    const withoutClaim = await findPrunable(repo.dir, deps);
    expect(withoutClaim.ok && withoutClaim.value.candidates.map((c) => c.path)).toContain(workspace);
    const file = ".git/spec-board/claims/alpha#1.json";
    repo.write(file, JSON.stringify({ ...claim({ sessionId: "codex-thread", workspace }), runtime: "codex" }));
    const pending = await findPrunable(repo.dir, deps);
    expect(pending.ok && pending.value.candidates).toEqual([]);
    repo.write(file, JSON.stringify({ schemaVersion: 2, ref: { runtime: "codex", id: "codex-thread" }, workspace }));
    const unreadableClaim = await findPrunable(repo.dir, deps);
    expect(unreadableClaim.ok && unreadableClaim.value.candidates.map((c) => c.path)).toContain(workspace);
  });

  test("actual historical enumeration can nominate a linked tree but cannot nominate a separate pilot clone", async () => {
    repo = repoWithOrigin("legacy-clone-isolation-");
    tree = createTree("legacy-empty-sessions-");
    mkdirSync(join(tree.root, "sessions"));
    const linked = repo.addWorktree("unsafe-linked", "feat/unsafe-linked");
    const pilot = repo.clone("exclusive-pilot");
    const legacyGit = gitAt(repo.dir, isolatedRunner);
    const pilotGit = gitAt(pilot.dir, isolatedRunner);
    const legacyCommon = gitCommonDir(legacyGit);
    const pilotCommon = gitCommonDir(pilotGit);
    expect(legacyCommon.ok && pilotCommon.ok && realpathSync(legacyCommon.value) !== realpathSync(pilotCommon.value)).toBe(true);
    expect(pilot.git("rev-parse", "HEAD")).toBe(linked.git("rev-parse", "HEAD"));
    expect(pilot.git("remote", "get-url", "origin")).toBe(repo.origin);
    expect(verifyPilotWorkspace(pilot.dir, repo.dir, isolatedRunner)).toEqual({ ok: true, value: realpathSync(pilot.dir) });
    expect(verifyPilotWorkspace(linked.dir, repo.dir, isolatedRunner).ok).toBe(false);
    const workspaces = loadWorkspaces(legacyGit);
    expect(workspaces.ok && workspaces.value.map(({ path }) => path)).toEqual([realpathSync(repo.dir), realpathSync(linked.dir)]);
    const report = await findPrunable(repo.dir, {
      runner: isolatedRunner, asyncRunner: cannedGh(isolatedAsyncRunner, [[["gh", "pr", "list"], { stdout: "[]" }]]),
      claudeHome: tree.root, env: {},
    });
    expect(report.ok).toBe(true);
    if (!report.ok) throw new Error(report.reason);
    expect(report.value.sessionsUnread).toBeUndefined();
    expect(report.value.prsUnchecked).toBeUndefined();
    expect(report.value.candidates.map(({ path }) => path)).toEqual([realpathSync(linked.dir)]);
    expect(report.value.candidates.map(({ path }) => path)).not.toContain(realpathSync(pilot.dir));
    expect(pilot.git("status", "--porcelain")).toBe("");
    expect(linked.git("rev-parse", "HEAD")).toBe(pilot.git("rev-parse", "HEAD"));
  });
});

function publishClaim(repo: TestRepo) {
  const record = { ...claimDocument().record, holder: { user: "Casey", host: "desktop" } };
  const commit = payloadCommit(gitAt(repo.dir, isolatedRunner), JSON.stringify(record));
  if (!commit.ok) throw Error(commit.reason);
  const ref = claimRef("alpha", "1");
  repo.git("push", "-q", "origin", commit.value + ":" + ref);
  return { ref, sha: commit.value };
}

describe("current writer cutover", () => {
  let repo: TestRepo;
  let linked: string;
  let peer: WorkingCopy;
  beforeAll(() => {
    repo = repoWithOrigin("writer-contract-");
    linked = repo.addWorktree("hidden", "spec-driven/resolve-docs-writer").dir;
    peer = repo.clone("peer");
  });
  afterAll(() => repo.cleanup());

  test("rollback uses the exact origin board while leaving local caches and remote history alone", async () => {
    const port = gitRecordPort(gitAt(peer.dir, isolatedRunner));
    if (!port) throw Error("missing board");
    const legacy = sessionDoc();
    const actor = { ref: claimant, host: "elsewhere" };
    const phase = phaseDoc({ tasks: [task({ done: true, doneBySession: actor })] });
    const base = port.commit({ kind: "absent" }, [
      { path: META_PATH, text: JSON.stringify({ layout: RECORD_LAYOUT }) },
      { path: sessionDocPath(legacy.ref), text: JSON.stringify(legacy) },
      { path: "specs/alpha/phases/1.json", text: JSON.stringify(phase) },
    ], "legacy registration and passive history");
    if (!base.ok) throw Error(base.reason);
    const registration = { path: sessionDocPath(actor.ref), text: JSON.stringify(sessionDoc(actor)) };
    const next = port.commit({ kind: "at", sha: base.value }, [registration], "qualified session on another machine");
    if (!next.ok) throw Error(next.reason);
    peer.git("push", "-q", "origin", base.value + ":" + RECORD_REF);
    repo.git("fetch", "-q", "origin", RECORD_REF + ":" + RECORD_TRACKING_REF);
    const result = await writerTransition(async (ctx, snapshot, generation) => {
      const file = join(repo.dir, ".git/spec-board/writer-floor.json");
      const bytes = readFileSync(file);
      const refreshSessions = async () => {
        peer.git("push", "-q", "origin", next.value + ":" + RECORD_REF);
        return ctx.refreshSessions();
      };
      expect(await rollbackWriter({ ...ctx, refreshSessions }, snapshot, generation)).toMatchObject({ ok: false, reason: expect.stringContaining("changed") });
      expect(readFileSync(file)).toEqual(bytes);
      repo.git("fetch", "-q", "--no-write-fetch-head", "origin", next.value);
      repo.git("replace", next.value, base.value);
      const before = repo.git("for-each-ref");
      expect(await rollbackWriter(ctx, snapshot, generation)).toMatchObject({ ok: false, reason: expect.stringContaining("registration") });
      expect(readFileSync(file)).toEqual(bytes);
      expect(repo.git("for-each-ref")).toBe(before);
      expect(peer.git("ls-remote", "--refs", "origin", RECORD_REF)).toBe(next.value + "\t" + RECORD_REF);
      const end = port.commit({ kind: "at", sha: next.value }, [{ path: registration.path, text: undefined }], "end");
      if (!end.ok) throw Error(end.reason);
      peer.git("push", "-q", "origin", end.value + ":" + RECORD_REF);
      const rolledBack = await rollbackWriter(ctx, snapshot, generation);
      expect(repo.git("for-each-ref")).toBe(before);
      expect(peer.git("ls-remote", "--refs", "origin", RECORD_REF)).toBe(end.value + "\t" + RECORD_REF);
      return rolledBack;
    });
    expect(result.ok).toBeTrue();
  }, 20_000);

  function writerTransition(check: (ctx: WriterTransitionContext, snapshot: SessionSnapshot, generation: string) => ReturnType<typeof rollbackWriter>) {
    const candidate = inspectCandidate(join(import.meta.dir, "../../../.."));
    if (!candidate.ok) throw Error(candidate.reason);
    const projectDir = realpathSync(repo.dir);
    const sources = [claudeSource, codexSource];
    const installations = sources.map((source) => ({ source, candidate: candidate.value }));
    const snapshot: SessionSnapshot = {
      sessions: [runtimeSession(claimant, { cwd: projectDir })],
      coverage: sources.map((source) => ({ source, state: "complete" })),
    };
    return withWorkspaceLease(projectDir, isolatedRunner, async (verifyLease) => {
      const refreshSessions = async () => ({ ok: true, value: snapshot } as const);
      const ctx: WriterTransitionContext = { projectDir, runner: isolatedRunner, own: claimant, verifyLease, installations, inspectCandidate, refreshSessions };
      const activation = await activateWriter(ctx, snapshot, true);
      if (!activation.ok) throw Error(activation.reason);
      return check(ctx, snapshot, activation.value);
    });
  }

  test("one floor protects linked checkouts, freezes on origin change and preserves remote-only claims", async () => {
    const result = await writerTransition(async (ctx, snapshot, generation) => {
      const { projectDir } = ctx;
      const file = join(projectDir, ".git/spec-board/writer-floor.json");
      const bytes = readFileSync(file, "utf8");
      expect(legacyWriterRefusal(linked, isolatedRunner)).toContain("managed writer");
      const other = runtimeSession({ ...claimant, source: claudeSource }, { cwd: linked });
      expect((await rollbackWriter(ctx, { ...snapshot, sessions: [...snapshot.sessions, other] }, generation)).ok).toBeFalse();
      repo.git("remote", "set-url", "origin", linked);
      expect(verifyWriter(ctx, generation).ok).toBeFalse();
      expect((await rollbackWriter(ctx, snapshot, generation)).ok).toBeFalse();
      repo.git("remote", "set-url", "origin", repo.origin);
      const { ref, sha } = publishClaim(repo);
      expect(await rollbackWriter(ctx, snapshot, generation)).toMatchObject({ ok: false, reason: expect.stringContaining("origin claims") });
      expect(repo.git("ls-remote", "--refs", "origin", ref)).toBe(sha + "\t" + ref);
      expect(readFileSync(file, "utf8")).toBe(bytes);
      repo.git("push", "-q", "--force-with-lease=" + ref + ":" + sha, "origin", ":" + ref);
      other.cwd = repo.root;
      return rollbackWriter(ctx, { ...snapshot, sessions: [...snapshot.sessions, other] }, generation);
    });
    expect(result).toEqual({ ok: true, value: true });
    expect(legacyWriterRefusal(linked, isolatedRunner)).toBeUndefined();
  });
});
