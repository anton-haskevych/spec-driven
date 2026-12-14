import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import type { PrEvidence } from "../commands/managed-pr-sync";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { isoTimestamp } from "../core/schedule";
import { phaseDocPath, prDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { runPairedPrSync, type PairedPrSync, type PrSyncAuthority, type PrSyncScope } from "../runtime/codex/paired-pr-sync";
import { runPairedSession } from "../runtime/codex/paired-session";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { pairedFixture } from "./paired-board-remote";
import { check, prView } from "./pr-factories";
import { prDoc, sessionDoc } from "./record-factories";

export async function pairedPrSyncChecks(repo: TestRepo, runner: Runner) {
  const { cwd, common, caller, generation, installations, activity, claudeRoot } = pairedFixture(repo, runner);
  const claude = await caller("claude");
  expect((await claude.release()).ok).toBeTrue();
  const codex = await caller("codex");
  const { originKey } = codex.base.expected;
  if (!originKey) throw Error("missing origin");
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey }));
  const spec = "alpha";
  const branch = "feat/alpha";
  const group = "default";
  const number = 875;
  const path = prDocPath(spec, group);
  const port = gitRecordPort(gitAt(cwd, runner));
  if (!port) throw Error("missing record port");
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => origin("rev-parse", RECORD_REF);
  const doc = (file: string): unknown => JSON.parse(origin("show", RECORD_REF + ":" + file));
  const claim = () => origin("rev-parse", claimRef(spec, "1"));
  const held = claim();
  const mirror = readFileSync(join(cwd, claimPath), "utf8");
  const main = origin("rev-parse", "main");
  function publishHead(parent: string) {
    const head = repo.git("commit-tree", "HEAD^{tree}", "-p", parent, "-m", "fixture work");
    repo.git("push", "-q", "origin", head + ":refs/heads/" + branch);
    return head;
  }
  const head = publishHead(main);
  const prior = { ...prDoc({ group, branch }), extra: "keep" };
  const registration = sessionDoc({ ...claude.actor, who: "spec-tests", mode: "babysit", spec,
    tree: basename(cwd), branch: "main", planVersion: 1, lastWriteAt: isoTimestamp(new Date()) });
  const seeded = await writeRecord(port, () => ({ ops: [
    { op: "update", path: specDocPath(spec), patch: { layout: RECORD_LAYOUT } },
    { op: "create", path, doc: prior },
    { op: "create", path: sessionDocPath(claude.actor.ref), doc: registration },
  ] }), { validate: validateRecordDoc });
  if (seeded.kind !== "landed") throw Error(seeded.kind);
  const fromClaude: typeof runPairedPrSync = (await import(join(claudeRoot, "skills/spec/tools/runtime/codex/paired-pr-sync.ts"))).runPairedPrSync;
  const approvals: PrSyncScope[] = [];
  const initial: PairedPrSync = { action: "pr-sync", spec, group, branch, number, headRefOid: head, generation, expectedTip: tip() };
  const evidence: PrEvidence = { authorization: "allowed", originKey, headOriginKey: originKey,
    view: prView({ headRefName: branch, headRefOid: head, number, checks: [check()] }) };
  const allow: PrSyncAuthority = {
    readPr(name) {
      if (name !== branch) throw Error("wrong PR branch");
      return { ok: true, value: structuredClone(evidence) };
    },
    async authorize(scope) {
      approvals.push(scope);
      return { ok: true, value: true };
    },
  };
  const run = (host: typeof codex, request: PairedPrSync, overrides: Partial<PrSyncAuthority> = {}) =>
    (host === claude ? fromClaude : runPairedPrSync)(host.selection, request, { ...allow, ...overrides }, host.deps);
  expect((await run(codex, initial)).ok).toBeFalse();
  expect(approvals).toBeEmpty();
  const session = (operation: Parameters<typeof runPairedSession>[1]) =>
    runPairedSession(codex.selection, operation, async () => ({ ok: true, value: true }), { ...codex.deps, memoryDir: repo.root });
  const notice = await session({ action: "notice", generation, spec });
  if (!notice.ok || notice.value.kind !== "notice") throw Error("missing session receipt");
  expect((await session({ action: "register", generation, spec, mode: "babysit", receipt: notice.value.receipt })).ok).toBeTrue();
  const original = tip();
  const request = { ...initial, expectedTip: original };
  const codexSession = sessionDocPath(codex.actor.ref);
  const stamp = doc(codexSession);
  expect((await run(codex, request, { readPr: () => ({ ok: false, reason: "missing observation" }) })).ok).toBeFalse();
  expect((await run(codex, request, { readPr: () => ({ ok: true, value: { ...evidence, headOriginKey: "fork" } }) })).ok).toBeFalse();
  expect(approvals).toBeEmpty();
  expect((await run(codex, request, { async authorize(scope) {
    scope.changes.length = 0;
    return { ok: true, value: true };
  } })).ok).toBeFalse();
  expect((await run(codex, request, { async authorize() {
    activity.codex = "resumed";
    return { ok: true, value: true };
  } })).ok).toBeFalse();
  let reads = 0;
  expect((await run(codex, request, { readPr() {
    const row = structuredClone(evidence);
    if (++reads === 3) row.view.checks = [check({ name: "A different passing check" })];
    return { ok: true, value: row };
  } })).ok).toBeFalse();
  expect(reads).toBe(3);
  expect(tip()).toBe(original);
  expect(doc(path)).toEqual(prior);

  expect(await run(codex, request)).toMatchObject({ ok: true, attemptedBy: codex.actor, value: { kind: "landed" } });
  const green = tip();
  expect(approvals.at(-1)).toMatchObject({ operation: request, evidence, main, prior, registration: stamp, own: codex.actor.ref,
    changes: [{ path, text: origin("show", green + ":" + path) + "\n" }] });
  expect(doc(path)).toEqual({ ...prior, state: "green", number, headRefOid: head });
  expect(origin("diff", "--name-only", original, green)).toBe(path);
  expect((await run(claude, request)).ok).toBeFalse();
  expect(await run(claude, { ...request, expectedTip: green })).toMatchObject({ ok: true, value: { kind: "unchanged" } });
  expect(tip()).toBe(green);

  const next = publishHead(head);
  expect((await run(claude, { ...request, expectedTip: green })).ok).toBeFalse();
  expect(tip()).toBe(green);
  evidence.view.headRefOid = next;
  evidence.view.checks = [check({ bucket: "running" })];
  const update = { ...request, expectedTip: green, headRefOid: next };
  expect(await run(claude, update)).toMatchObject({ ok: true, attemptedBy: claude.actor, value: { kind: "landed" } });
  const current = tip();
  expect(doc(path)).toEqual({ ...prior, state: "open", number, headRefOid: next });
  evidence.view.checks = [check()];
  expect((await run(codex, { ...update, expectedTip: current }, { async authorize(scope) {
    const concurrent = await writeRecord(port, () => ({ ops: [{ op: "update", path, patch: { extra: "other session" } }] }),
      { validate: validateRecordDoc });
    if (concurrent.kind !== "landed") throw Error("fixture race failed");
    return allow.authorize(scope);
  } })).ok).toBeFalse();
  expect(doc(path)).toEqual({ ...prior, extra: "other session", state: "open", number, headRefOid: next });
  expect(doc(codexSession)).toEqual(stamp);
  expect(doc(sessionDocPath(claude.actor.ref))).toEqual(registration);
  expect(origin("rev-parse", "main")).toBe(main);

  const lane = prDocPath(spec, "B");
  const specPath = specDocPath(spec);
  const mode = await writeRecord(port, () => ({ ops: [
    { op: "update", path: specPath, patch: { planVersion: 2, specBranch: { cutFrom: main, cutAt: "2026-11-10T12:00:00Z", shipAlone: [] } } },
    { op: "update", path: phaseDocPath(spec, "1"), patch: { pr: "B" } },
    { op: "create", path: lane, doc: prDoc({ group: "B", branch: "feat/alpha-pr-b" }) },
    { op: "update", path: codexSession, patch: { planVersion: 2 } },
  ] }), { validate: validateRecordDoc });
  if (mode.kind !== "landed") throw Error(mode.kind);
  const merge = repo.git("commit-tree", "HEAD^{tree}", "-p", main, "-p", next, "-m", "fixture merge");
  evidence.view = { ...evidence.view, state: "MERGED", mergeCommit: merge, closedAt: "2026-12-11T12:00:00Z" };
  const final = { ...update, expectedTip: mode.tip };
  expect((await run(codex, final)).ok).toBeFalse();
  expect(tip()).toBe(mode.tip);
  repo.git("push", "-q", "origin", merge + ":refs/heads/main");
  expect((await run(claude, final)).ok).toBeFalse();
  expect((await run(codex, final, { async authorize(scope) {
    scope.changes = scope.changes.filter(file => file.path !== lane);
    return { ok: true, value: true };
  } })).ok).toBeFalse();
  expect(tip()).toBe(mode.tip);
  expect(await run(codex, final)).toMatchObject({ ok: true, value: { kind: "landed" } });
  expect(approvals.at(-1)?.changes.map(file => file.path).sort()).toEqual([path, lane, specPath].sort());
  expect(origin("diff", "--name-only", mode.tip, tip()).split("\n").sort()).toEqual([path, lane, specPath].sort());
  expect(doc(path)).toMatchObject({ state: "merged", mergedSha: merge, headRefOid: next, extra: "other session" });
  expect(doc(lane)).toMatchObject({ state: "merged", mergedSha: merge, number });
  expect(doc(specPath)).not.toHaveProperty("specBranch");
  expect(origin("rev-parse", "main")).toBe(merge);
  expect(claim()).toBe(held);
  expect(readFileSync(join(cwd, claimPath), "utf8")).toBe(mirror);
  expect(listOutbox(outboxDir(common))).toBeEmpty();
  expect(repo.git("status", "--porcelain")).toBe("");
}
