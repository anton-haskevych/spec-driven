import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { writeManagedExport, type ExportDeps, type ExportRequest, type ExportScope } from "../commands/managed-export";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { sessionDocPath } from "../sessions/session-doc";
import { fakeCheckout, type FakeCheckout } from "./command-deps";
import { docOf, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, sessionDoc } from "./record-factories";
import { claimant, claudeSource } from "./runtime-claim-factories";
import { createTree, joinedFiles, type Tree } from "./tree";

const phase = phaseDoc();
const specPath = specDocPath("alpha");
const phasePath = phaseDocPath("alpha", phase.id);
const folder = "docs/specs/alpha/";
const progress = folder + "progress.md";
const target = folder + phase.file;
const now = () => new Date("2026-12-12T00:00:00Z");
const generation = crypto.randomUUID();
const allowed = { ok: true, value: true } as const;
const denied = { ok: false, reason: "held" } as const;
const approval = (scope: ExportScope) => scope.generation === generation && scope.spec === "alpha" ? allowed : denied;

let tree: Tree;
let dir: string;
let deps: ExportDeps;
let request: ExportRequest;
let checkout: FakeCheckout;
const text = (path: string) => readFileSync(join(dir, path), "utf8");
const run = (overrides: Partial<ExportRequest> = {}) => writeManagedExport(dir, { ...request, ...overrides }, deps);
const change = (docs: Record<string, unknown>) => { request.tip = seedRecord(checkout.record, docs); };

beforeEach(() => {
  tree = createTree("managed-export-");
  dir = realpathSync(tree.root);
  joinedFiles(tree, [phase]);
  const head = "b".repeat(40);
  checkout = fakeCheckout({ commonDir: join(dir, ".git"), head, branch: "main", answers: [
    [["git", "log", "--format=%H", "-n50", "origin/main", "--", progress], {}],
  ] });
  request = { generation, action: "unjoin", spec: "alpha", head, branch: "main", tip: "" };
  change({ [META_PATH]: { layout: RECORD_LAYOUT }, ...joinedDocs("alpha", [phase], { layout: RECORD_LAYOUT }) });
  deps = {
    ...checkout, now, env: { CODEX_THREAD_ID: claimant.id }, authorizeExport: approval,
    boardSession: { own: claimant, sources: [claimant.source, claudeSource], verifyLease: () => allowed },
  };
});

afterEach(() => tree.cleanup());

test("approval binds the exact action, writer, checkout, files and record scope", async () => {
  const scopes: ExportScope[] = [];
  deps.authorizeExport = (scope) => {
    scopes.push(scope);
    return scope.action === "export" ? allowed : denied;
  };
  expect((await run()).ok).toBeFalse();
  expect(scopes[0]).toMatchObject({
    ...request, projectDir: dir, actor: { ref: claimant, host: hostname() }, who: "spec-tests",
    files: [{ path: progress }, { path: target }], remove: [phasePath, specPath],
  });
  expect(text(target)).not.toContain("Do the thing");
  expect(await run({ action: "export" })).toMatchObject({ ok: true, value: { kind: "exported", sha: request.tip } });
  expect(scopes[1]?.remove).toEqual([]);
  expect(text(target)).toContain("Do the thing");
  expect(text(progress)).toContain("On the board");
  expect(checkout.record.tip).toBe(request.tip);
});

test("unjoin confirms the exact landing before removing the banner and preserves unrelated documents", async () => {
  const other = { ref: { ...claimant, source: claudeSource } };
  const session = sessionDoc(other);
  change({ [sessionDocPath(other.ref)]: session, "other.json": { extension: true } });
  const record = checkout.record;
  let staged = "";
  record.racerBeforeNextPush = () => { staged = text(progress); };
  const result = await run();
  expect(result).toMatchObject({ ok: true, value: { kind: "unjoined", sha: record.tip } });
  expect(staged).toContain("On the board");
  expect(staged).toContain("Phase 1");
  expect(text(progress)).not.toContain("On the board");
  expect(docOf(record, sessionDocPath(claimant))).toMatchObject({ ref: claimant, host: hostname(), spec: "alpha" });
  expect(docOf(record, sessionDocPath(other.ref))).toEqual(session);
  expect(docOf(record, specPath)).toBeUndefined();
  expect(docOf(record, "other.json")).toEqual({ extension: true });
});

test("no authority, wrong writer, stale generation, changed checkout or lost lease cannot edit files", async () => {
  const original = text(target);
  for (const overrides of [{ tip: "old" }, { head: "old" }, { branch: "old" }, { generation: crypto.randomUUID() }]) {
    expect((await run(overrides)).ok).toBeFalse();
  }
  expect((await writeManagedExport(dir, request, { ...deps, authorizeExport: undefined })).ok).toBeFalse();
  expect((await writeManagedExport(dir, request, { ...deps, env: { CLAUDE_CODE_SESSION_ID: claimant.id } })).ok).toBeFalse();
  const before = checkout.record.fetches;
  deps.boardSession.verifyLease = () => checkout.record.fetches === before ? allowed : denied;
  expect((await run()).ok).toBeFalse();
  expect(text(target)).toBe(original);
  expect(checkout.record.tip).toBe(request.tip);
});

test("holds offline or pending work even when a current tracking copy exists", async () => {
  checkout.record.fetchTip();
  checkout.record.offline = true;
  expect((await run({ action: "export" })).ok).toBeFalse();
  checkout.record.offline = false;
  tree.write(".git/spec-board/outbox/1.json", "{}");
  expect((await run()).ok).toBeFalse();
  expect(text(target)).not.toContain("Do the thing");
});

test("refuses incompatible layouts, mismatched owners, stale registrations, incomplete or extended removals", async () => {
  const valid = joinedDocs("alpha", [phase], { layout: RECORD_LAYOUT });
  for (const layout of [RECORD_LAYOUT - 1, RECORD_LAYOUT + 1]) {
    change({ [META_PATH]: { layout } });
    expect((await run()).ok).toBeFalse();
  }
  change({ [META_PATH]: { layout: RECORD_LAYOUT } });
  for (const extra of [{ layout: 1 }, { owner: "Other Person" }, { phases: ["1", "2"] }, { extension: true }]) {
    change({ [specPath]: { ...valid[specPath], ...extra } });
    expect((await run()).ok).toBeFalse();
  }
  change({ ...valid, [sessionDocPath(claimant)]: sessionDoc({ ref: claimant, who: "spec-tests", host: "elsewhere" }) });
  expect((await run()).ok).toBeFalse();
  expect(text(target)).not.toContain("Do the thing");
});

test("refuses missing files, symlink targets and unsafe pointers before touching any file", async () => {
  const original = text(progress);
  rmSync(join(dir, target));
  expect((await run()).ok).toBeFalse();
  const outside = tree.write("other.md", "private");
  symlinkSync(outside, join(dir, target));
  expect((await run()).ok).toBeFalse();
  change({ [phasePath]: { ...phase, file: "../../../other.md" } });
  expect((await run()).ok).toBeFalse();
  expect(text(progress)).toBe(original);
  expect(text("other.md")).toBe("private");
});

test("unknown task fields survive a file export and block whole-document deletion", async () => {
  const extended = { ...phase, tasks: phase.tasks.map((task) => ({ ...task, extension: "preserve" })) };
  change({ [phasePath]: extended });
  expect((await run()).ok).toBeFalse();
  expect((await run({ action: "export" })).ok).toBeTrue();
  expect(docOf(checkout.record, phasePath)).toEqual(extended);
});

test("local or origin changes during authorization invalidate the exact preview", async () => {
  const original = text(progress);
  deps.authorizeExport = () => { tree.write(target, "new prose"); return allowed; };
  expect((await run()).ok).toBeFalse();
  expect(text(target)).toBe("new prose");
  deps.authorizeExport = () => { seedRecord(checkout.record, { [phasePath]: { ...phase, title: "new" } }); return allowed; };
  expect((await run()).ok).toBeFalse();
  expect(text(progress)).toBe(original);
  expect(text(target)).toBe("new prose");
});

test("a local change after export blocks deletion at the push boundary", async () => {
  const record = checkout.record;
  const commit = record.commit;
  record.commit = (...args) => {
    const result = commit(...args);
    tree.write(target, "keep me");
    return result;
  };
  expect((await run()).ok).toBeFalse();
  expect(text(target)).toBe("keep me");
  expect(text(progress)).toContain("On the board");
  expect(record.tip).toBe(request.tip);
});

test("a racing edit stays on origin and the exported files retain the board banner", async () => {
  const record = checkout.record;
  record.racerBeforeNextPush = () => { seedRecord(record, { [phasePath]: { ...phase, title: "new" } }); };
  expect((await run()).ok).toBeFalse();
  expect(docOf(record, phasePath)).toHaveProperty("title", "new");
  expect(text(progress)).toContain("On the board");
});

test("lost readback after a successful push leaves the banner for reconciliation", async () => {
  const record = checkout.record;
  record.racerBeforeNextPush = () => record.failNextFetch();
  expect((await run()).ok).toBeFalse();
  expect(docOf(record, specPath)).toBeUndefined();
  expect(text(progress)).toContain("On the board");
});
