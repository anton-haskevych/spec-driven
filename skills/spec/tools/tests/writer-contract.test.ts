import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { CLAIM_REFS, claimRef } from "../claims/remote-payload";
import type { Result } from "../core/result";
import { validateRecordDoc } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { flushOutbox, OUTBOX_LOCK, outboxDir, queueIntent } from "../record/outbox";
import { legacyWriterRefusal } from "../runtime/legacy-writer";
import type { SessionSnapshot } from "../runtime/sessions";
import { activateWriter, readWriterGeneration, rollbackWriter, verifyWriter, type WriterTransitionContext } from "../runtime/writer-contract";
import { withWorkspaceLease } from "../workspaces/coordination";
import { fakeRecord } from "./fake-record";
import { claimant, claimDocument, claudeSource, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";
import { gitStub, type CannedRuns } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("writer-"); });
afterEach(() => tree.cleanup());

const root = realpathSync(join(import.meta.dir, "../../../.."));
const candidate = { root, version: "candidate", revision: "sha256:" + "a".repeat(64) };
const claude = { source: claudeSource, candidate: { ...candidate, root: "/other-installation" } };
const codex = { source: codexSource, candidate };
const installations = [claude, codex];
const floor = ".git/spec-board/writer-floor.json";

async function fixture(check: (ctx: WriterTransitionContext, snapshot: SessionSnapshot, file: string) => Promise<void>,
  origin: CannedRuns = [[["git", "remote"], { stdout: "" }]]) {
  const projectDir = realpathSync(tree.root);
  const runner = gitStub({ commonDir: join(projectDir, ".git"), answers: [
    ...origin,
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"],
      { stdout: "worktree " + projectDir + "\0HEAD " + "a".repeat(40) + "\0branch refs/heads/main\0\0" }],
  ] });
  const snapshot: SessionSnapshot = {
    sessions: [runtimeSession(claimant, { cwd: projectDir })],
    coverage: installations.map(({ source }) => ({ source, state: "complete" })),
  };
  const result = await withWorkspaceLease(projectDir, runner, async (verifyLease) => {
    const inspectCandidate: WriterTransitionContext["inspectCandidate"] = (path) => ({ ok: true, value: { ...candidate, root: path } });
    const refreshSessions = async () => ({ ok: true, value: snapshot } as const);
    await check({ projectDir, runner, verifyLease, own: claimant, installations, inspectCandidate, refreshSessions }, snapshot, join(projectDir, floor));
    return verifyLease();
  });
  expect(result.ok).toBeTrue();
}

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

test("managed verification permits queued replay under the flush lock, but rollback requires a drained queue", () => fixture(async (ctx, snapshot, file) => {
  const generation = unwrap(await activateWriter(ctx, snapshot, true));
  const dir = outboxDir(join(ctx.projectDir, ".git"));
  const actor = { ref: ctx.own, host: hostname() };
  queueIntent(dir, { actor, session: ctx.own.id, command: "fixture", args: {} }, new Date());
  expect((await rollbackWriter(ctx, snapshot, generation)).ok).toBeFalse();
  expect(unwrap(readWriterGeneration(ctx))).toBe(generation);
  const boardSession = { own: ctx.own, sources: installations.map((i) => i.source), verifyLease: () => verifyWriter(ctx, generation) };
  const runners = { fixture: () => {
    expect(existsSync(join(dir, OUTBOX_LOCK))).toBeTrue();
    return () => ({ unchanged: true } as const);
  } };
  const result = await flushOutbox(fakeRecord(), dir, runners, { boardSession, validate: validateRecordDoc });
  expect(result).toMatchObject({ kind: "flushed", sent: 1, pending: 0 });
  const lock = join(dir, OUTBOX_LOCK);
  mkdirSync(lock);
  expect((await rollbackWriter(ctx, snapshot, generation)).ok).toBeFalse();
  rmSync(lock, { recursive: true });
  expect((await rollbackWriter(ctx, snapshot, generation)).ok).toBeTrue();
  expect(existsSync(file)).toBeFalse();
}));

test("rollback preserves late claims, pending work and a replacement generation during the native refresh", () => fixture(async (ctx, snapshot, file) => {
  const generation = unwrap(await activateWriter(ctx, snapshot, true));
  const bytes = readFileSync(file, "utf8");
  for (const path of ["claims/alpha#1.json", "outbox/1.json", "page/running.json", "crew/reservations.json", "interactive/pending.json"]) {
    const refreshSessions = async () => {
      tree.write(".git/spec-board/" + path, JSON.stringify(claimDocument().record));
      return ctx.refreshSessions();
    };
    expect((await rollbackWriter({ ...ctx, refreshSessions }, snapshot, generation)).ok).toBeFalse();
    expect(readFileSync(file, "utf8")).toBe(bytes);
    rmSync(join(ctx.projectDir, ".git/spec-board", path));
  }
  const replacement = crypto.randomUUID();
  const refreshSessions = async () => {
    writeFileSync(file, bytes.replace(generation, replacement));
    return ctx.refreshSessions();
  };
  expect((await rollbackWriter({ ...ctx, refreshSessions }, snapshot, generation)).ok).toBeFalse();
  expect(unwrap(readWriterGeneration(ctx))).toBe(replacement);
}));

test("rollback preserves the floor when origin changes during the final native session refresh", async () => {
  const url = { stdout: "https://fixture.invalid/repo\n" };
  const listing = { stdout: "", code: 0 };
  const refs = ["git", "ls-remote", "--refs", "origin"];
  await fixture(async (ctx, snapshot, file) => {
    const generation = unwrap(await activateWriter(ctx, snapshot, true));
    const original = readFileSync(file);
    for (const ref of [claimRef("alpha", "1"), RECORD_REF, undefined]) {
      let reads = 0;
      const refreshSessions = async () => {
        if (++reads === 2) {
          if (ref) listing.stdout = "a".repeat(40) + "\t" + ref + "\n";
          else listing.code = 1;
        }
        return ctx.refreshSessions();
      };
      const result = await rollbackWriter({ ...ctx, refreshSessions }, snapshot, generation);
      expect(reads).toBe(2);
      expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("origin claims or board") });
      expect(readFileSync(file)).toEqual(original);
      listing.stdout = "";
      listing.code = 0;
    }
    expect(unwrap(await rollbackWriter(ctx, snapshot, generation))).toBeTrue();
  }, [
    [["git", "remote", "get-url", "--all", "origin"], url],
    [["git", "remote", "get-url", "--push", "--all", "origin"], url],
    [["git", "config", "--name-only", "--get-regexp", "^url\\..*\\.(insteadof|pushinsteadof)$"], { code: 1 }],
    [[...refs, CLAIM_REFS + "/*"], {}],
    [[...refs, RECORD_REF], {}],
    [[...refs, CLAIM_REFS + "/*", RECORD_REF], listing],
  ]);
});

test("pending interactive dispatch blocks transitions while its holder can still verify the writer", () => fixture(async (ctx, snapshot, file) => {
  const path = ".git/spec-board/interactive";
  const dir = join(ctx.projectDir, path);
  const pending = tree.write(path + "/dispatch.json", JSON.stringify({ ref: claimant }));
  expect((await activateWriter(ctx, snapshot, true)).ok).toBeFalse();
  expect(existsSync(file)).toBeFalse();
  rmSync(pending);
  const generation = unwrap(await activateWriter(ctx, snapshot, true));
  const bytes = readFileSync(file);
  const dispatch = JSON.stringify({ generation, ref: claimant });
  writeFileSync(pending, dispatch);
  expect(verifyWriter(ctx, generation).ok).toBeTrue();
  expect((await rollbackWriter(ctx, snapshot, generation)).ok).toBeFalse();
  expect(readFileSync(pending, "utf8")).toBe(dispatch);
  expect(readFileSync(file)).toEqual(bytes);
  rmSync(dir, { recursive: true });
  symlinkSync(tree.write("external", dispatch), dir);
  expect((await rollbackWriter(ctx, snapshot, generation)).ok).toBeFalse();
  expect(readFileSync(file)).toEqual(bytes);
  expect(readFileSync(dir, "utf8")).toBe(dispatch);
  rmSync(dir);
  expect((await rollbackWriter(ctx, snapshot, generation)).ok).toBeTrue();
  tree.write(path, dispatch);
  expect((await activateWriter(ctx, snapshot, true)).ok).toBeFalse();
  expect(existsSync(file)).toBeFalse();
}));

test("activation is explicit and only a fresh dual-source contract can replace legacy access", () => fixture(async (ctx, snapshot, file) => {
  expect(readWriterGeneration(ctx).ok).toBeFalse();
  expect((await activateWriter(ctx, snapshot, false)).ok).toBeFalse();
  expect((await activateWriter(ctx, { ...snapshot, sessions: [] }, true)).ok).toBeFalse();
  expect((await activateWriter(ctx, { ...snapshot, coverage: snapshot.coverage.slice(1) }, true)).ok).toBeFalse();
  for (const updates of [
    { installations: [codex] }, { installations: [claude, claude] },
    { installations: [codex, { ...claude, candidate: { ...candidate, revision: "old" } }] },
    { installations: [claude, { ...codex, candidate: claude.candidate }] },
    { own: { ...claimant, source: otherCodexSource } },
    { verifyLease: () => ({ ok: false, reason: "lost" } as const) },
  ]) expect((await activateWriter({ ...ctx, ...updates }, snapshot, true)).ok).toBeFalse();
  expect(existsSync(file)).toBeFalse();
  expect(legacyWriterRefusal(ctx.projectDir, ctx.runner)).toBeUndefined();
  const both = { ...snapshot, sessions: [...snapshot.sessions, runtimeSession({ ...claimant, source: claudeSource }, { cwd: ctx.projectDir })] };
  const generation = unwrap(await activateWriter(ctx, both, true));
  expect(legacyWriterRefusal(ctx.projectDir, ctx.runner)).toContain("managed writer");
  expect(unwrap(readWriterGeneration({ ...ctx, installations: [codex, claude] }))).toBe(generation);
  expect((await activateWriter(ctx, snapshot, true)).ok).toBeFalse();
  expect((await rollbackWriter(ctx, both, generation)).ok).toBeFalse();
  expect((await rollbackWriter(ctx, snapshot, generation)).ok).toBeTrue();
  expect(legacyWriterRefusal(ctx.projectDir, ctx.runner)).toBeUndefined();
  expect(unwrap(await activateWriter(ctx, snapshot, true))).not.toBe(generation);
  expect(verifyWriter(ctx, generation).ok).toBeFalse();
  expect((await rollbackWriter(ctx, snapshot, generation)).ok).toBeFalse();
}));

test("each verification checks executable bytes, source, path and schema", () => fixture(async (ctx, snapshot, file) => {
  const generation = unwrap(await activateWriter(ctx, snapshot, true));
  const inspectCandidate: WriterTransitionContext["inspectCandidate"] = (path) => path === root
    ? ctx.inspectCandidate(path) : { ok: true, value: { ...claude.candidate, revision: "changed" } };
  expect(verifyWriter({ ...ctx, inspectCandidate }, generation).ok).toBeFalse();
  expect(verifyWriter({ ...ctx, installations: [codex, { ...claude, candidate }] }, generation).ok).toBeFalse();
  expect(verifyWriter({ ...ctx, installations: [claude, { ...codex, source: otherCodexSource }] }, generation).ok).toBeFalse();
  const text = readFileSync(file, "utf8");
  for (const body of ["{", text.replace('"schemaVersion":1', '"schemaVersion":2')]) {
    writeFileSync(file, body);
    expect(verifyWriter(ctx, generation).ok).toBeFalse();
    expect((await rollbackWriter(ctx, snapshot, generation)).ok).toBeFalse();
    expect(readFileSync(file, "utf8")).toBe(body);
  }
  rmSync(file);
  symlinkSync(tree.write("other", text), file);
  expect(verifyWriter(ctx, generation).ok).toBeFalse();
  expect((await rollbackWriter(ctx, snapshot, generation)).ok).toBeFalse();
}));

test("unknown jobs, queued writes and unreadable claims preserve state", () => fixture(async (ctx, snapshot, file) => {
  for (const job of ["prune/running.pid", "prune/running.json", "prune/running.lock",
    "page/running.json", "page/starting-token.json", "crew/run-alpha.md", "outbox/1.json", "claims/alpha#1.json"]) {
    const path = tree.write(".git/spec-board/" + job, "unresolved");
    expect((await activateWriter(ctx, snapshot, true)).ok).toBeFalse();
    rmSync(path);
  }
  const generation = unwrap(await activateWriter(ctx, snapshot, true));
  const bytes = readFileSync(file, "utf8");
  const record = JSON.stringify(claimDocument().record);
  const path = tree.write(".git/spec-board/claims/alpha#1.json", record);
  expect(verifyWriter(ctx, generation).ok).toBeTrue();
  expect((await rollbackWriter(ctx, snapshot, generation)).ok).toBeFalse();
  expect(readFileSync(path, "utf8")).toBe(record);
  rmSync(path);
  tree.write(".git/spec-board/prune/running.json", "{}");
  expect(verifyWriter(ctx, generation).ok).toBeFalse();
  expect((await rollbackWriter(ctx, snapshot, generation)).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(bytes);
}));

test("rollback cannot resolve an unknown start through a missing parent component", () => fixture(async (ctx, snapshot, file) => {
  const generation = unwrap(await activateWriter(ctx, snapshot, true));
  const before = readFileSync(file, "utf8");
  const peer = { ...claimant, source: claudeSource };
  const cwd = join(ctx.projectDir, "missing") + "/../..";
  const observed = { ...snapshot, sessions: [...snapshot.sessions, runtimeSession(peer, { cwd })] };
  expect((await rollbackWriter(ctx, observed, generation)).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(before);
  expect((await rollbackWriter(ctx, snapshot, generation)).ok).toBeTrue();
}));

test("a single package and complete self snapshot cannot activate or inherit exclusive project authority", () => fixture(async (ctx, snapshot, file) => {
  const single = { ...ctx, installations: [codex] };
  snapshot.coverage = [{ source: codexSource, state: "complete" }];
  expect((await activateWriter(single, snapshot, true)).ok).toBeFalse();
  expect(existsSync(file)).toBeFalse();
  const generation = crypto.randomUUID();
  writeFileSync(file, JSON.stringify({ schemaVersion: 2, generation, installations: [codex] }));
  expect(verifyWriter(single, generation).ok).toBeFalse();
  expect((await rollbackWriter(single, snapshot, generation)).ok).toBeFalse();
  expect(existsSync(file)).toBeTrue();
}));
