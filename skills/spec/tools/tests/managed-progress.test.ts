import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { managedBoard } from "../commands/managed-board";
import { phaseDocPath, questionDocPath, specDocPath } from "../plan/kinds";
import { aboutPhase } from "../questions/question-doc";
import { blobVersion, serializeDoc } from "../record/document";
import { RECORD_LAYOUT } from "../record/layout";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath, target } from "./claims-managed-fixture";
import { docOf, seedRecord } from "./fake-record";
import { floor, holder, now, phase, progressFixture } from "./managed-progress-fixture";
import { joinedDocs, phaseDoc, questionDoc, specDoc, task } from "./record-factories";
import { claimant, claudeSource } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

const actor = { ref: claimant, host: holder.host };
const path = phaseDocPath(target.spec, target.phase);
let tree: Tree;
beforeEach(() => { tree = createTree("managed-progress-"); });
afterEach(() => tree.cleanup());

function fixture() {
  return progressFixture(tree);
}

test("joined notes stamp the actual session and preserve task state", async () => {
  const { dir, deps, record, note } = fixture();
  const result = await managedBoard(dir, note, deps);
  expect(result).toMatchObject({ ok: true, value: { kind: "landed", sha: record.tip }, attemptedBy: actor });
  expect(docOf(record, path)).toMatchObject({ handoff: { by: claimant.id, actor, note: note.note }, tasks: phase.tasks });
  expect(docOf(record, sessionDocPath(claimant))).toMatchObject({ ...actor, who: holder.user, spec: "alpha" });
});

test("a tick records evidence, holder and source", async () => {
  const { dir, deps, record, tick } = fixture();
  const result = await managedBoard(dir, tick, deps);
  expect(result).toMatchObject({ ok: true, value: { kind: "landed", sha: record.tip } });
  expect(docOf(record, path)).toMatchObject({ tasks: [{ done: true, doneBySession: actor, evidence: tick.evidence }] });
});

test("stale versions refuse overwrites and explicit clears retain unrelated fields", async () => {
  const { dir, deps, record, note } = fixture();
  const prior = { ...phase, extension: true, handoff: { by: "other", at: "2026-12-11T09:30:00Z", note: "pending" } };
  const tip = seedRecord(record, { [path]: prior });
  const phaseVersion = blobVersion(serializeDoc(prior));
  expect((await managedBoard(dir, note, deps)).ok).toBeFalse();
  for (const text of ["", "  ", "## Needs you\n\n- Decision?"]) {
    expect((await managedBoard(dir, { ...note, phaseVersion, note: text }, deps)).ok).toBeFalse();
  }
  expect(record.tip).toBe(tip);
  expect((await managedBoard(dir, { ...note, phaseVersion, note: null }, deps)).ok).toBeTrue();
  expect(docOf(record, path)).toEqual({ ...phase, extension: true });
});

test("queued work, forged authors, file plans and missing phase readers cannot write", async () => {
  const { dir, deps, record, note, tick } = fixture();
  const tip = record.tip;
  const spoofed = { ...tick, actor: { ...actor, host: "elsewhere" } };
  expect((await managedBoard(dir, spoofed, deps)).ok).toBeFalse();
  expect((await managedBoard(dir, note, { ...deps, read: undefined })).ok).toBeFalse();
  expect((await managedBoard(dir, note, { ...deps, holder: { ...holder, host: "elsewhere" } })).ok).toBeFalse();
  expect((await managedBoard(dir, { ...note, generation: crypto.randomUUID() }, deps)).ok).toBeFalse();
  expect((await managedBoard(dir, note, { ...deps, env: { CODEX_THREAD_ID: "someone" } })).ok).toBeFalse();
  expect(record.tip).toBe(tip);
  record.landFromAnotherMachine([{ path: specDocPath("alpha"), text: undefined }]);
  expect((await managedBoard(dir, note, deps)).ok).toBeFalse();
  expect(existsSync(join(dir, "docs/specs/alpha/in-flight/phase-1.md"))).toBeFalse();
  const restored = seedRecord(record, joinedDocs("alpha", [phase], { layout: RECORD_LAYOUT }));
  const queue = tree.write(".git/spec-board/outbox/1.json", "{}");
  expect((await managedBoard(dir, tick, deps)).ok).toBeFalse();
  expect(existsSync(queue)).toBeTrue();
  expect(record.tip).toBe(restored);
});

test("foreign, displaced and missing reservations do not authorize a tick", async () => {
  const { dir, deps, record, tick, observed } = fixture();
  const tip = record.tip;
  const expected = structuredClone(tick.expected);
  expected.remote.sha = "e".repeat(40);
  expect((await managedBoard(dir, { ...tick, expected }, deps)).ok).toBeFalse();
  const different = { ...claimant, source: claudeSource };
  const foreign = { ...deps, own: different, env: { CLAUDE_CODE_SESSION_ID: different.id } };
  expect((await managedBoard(dir, tick, foreign)).ok).toBeFalse();
  observed.documents = [];
  expect((await managedBoard(dir, tick, deps)).ok).toBeFalse();
  observed.documents = [tick.expected.local];
  observed.remoteDocuments = [];
  expect((await managedBoard(dir, tick, deps)).ok).toBeFalse();
  expect(record.tip).toBe(tip);
});

test("the claimant and writer generation are checked again on a push retry", async () => {
  for (const file of [claimPath, floor]) {
    const { dir, deps, record, tick } = fixture();
    record.racerBeforeNextPush = () => {
      seedRecord(record, { "other.json": { keep: true } });
      tree.write(file, "{}");
    };
    expect((await managedBoard(dir, tick, deps)).ok).toBeFalse();
    expect(docOf(record, path)).toEqual(phase);
    expect(existsSync(join(dir, claimPath + ".lock"))).toBeFalse();
  }
});

test("a moved task or simultaneous note edit wins a record race", async () => {
  const { dir, deps, record, tick, note } = fixture();
  const moved = phaseDoc({ id: "2", tasks: phase.tasks });
  const empty = { ...phase, tasks: [] };
  record.racerBeforeNextPush = () => seedRecord(record, joinedDocs("alpha", [empty, moved], { layout: RECORD_LAYOUT }));
  expect((await managedBoard(dir, tick, deps)).ok).toBeFalse();
  expect(docOf(record, phaseDocPath("alpha", "2"))).toEqual(moved);
  expect((await managedBoard(dir, { ...tick, phaseVersion: blobVersion(serializeDoc(empty)) }, deps)).ok).toBeFalse();
  const prior = { ...phase, handoff: { by: "other", note: "do not erase", at: now().toISOString() } };
  seedRecord(record, joinedDocs("alpha", [phase], { layout: RECORD_LAYOUT }));
  record.racerBeforeNextPush = () => seedRecord(record, { [path]: prior });
  expect((await managedBoard(dir, note, deps)).ok).toBeFalse();
  expect(docOf(record, path)).toEqual(prior);
});

test("ambiguous push outcome never queues progress or changes the tick author", async () => {
  const { dir, deps, record, tick } = fixture();
  const push = record.push;
  record.push = (commit, lease) => {
    push(commit, lease);
    return { kind: "offline", reason: "response lost" };
  };
  expect(await managedBoard(dir, tick, deps)).toMatchObject({ ok: false, attemptedBy: actor });
  const tip = record.tip;
  const refreshed = { ...tick, phaseVersion: blobVersion(serializeDoc(docOf(record, path))) };
  expect(await managedBoard(dir, refreshed, deps)).toMatchObject({ ok: true, value: { kind: "unchanged" } });
  expect((await managedBoard(dir, { ...refreshed, evidence: "2026-12-12" }, deps)).ok).toBeFalse();
  expect(record.tip).toBe(tip);
  expect(existsSync(join(dir, ".git/spec-board/outbox"))).toBeFalse();
});

test("a gate consumes recorded approval and cannot be closed by sending free text", async () => {
  const { dir, deps, record, tick } = fixture();
  const gate = { ...phase, tasks: [task({ gate: true, text: "Gate: agree" })] };
  const request = { ...tick, phaseVersion: blobVersion(serializeDoc(gate)) };
  const tip = seedRecord(record, { [path]: gate });
  expect((await managedBoard(dir, request, deps)).ok).toBeFalse();
  const approved = { ...request, evidence: undefined };
  expect((await managedBoard(dir, approved, deps)).ok).toBeFalse();
  expect(record.tip).toBe(tip);
  const answer = { by: "Reviewer", at: now().toISOString(), text: "Approved" };
  const q = questionDoc({ about: aboutPhase("alpha", "1", tick.task), kind: "gate", answer });
  seedRecord(record, { [questionDocPath("alpha", q.id)]: q });
  expect((await managedBoard(dir, approved, deps)).ok).toBeTrue();
  expect(docOf(record, path)).toMatchObject({ tasks: [{ done: true, doneBySession: actor, evidence: expect.stringContaining(answer.by) }] });
});

test("reassignment and an unavailable board cannot hide an edit in a queue", async () => {
  const { dir, deps, record, tick } = fixture();
  const tip = seedRecord(record, { [specDocPath("alpha")]: specDoc({ name: "alpha", layout: RECORD_LAYOUT, owner: "someone" }) });
  expect((await managedBoard(dir, tick, deps)).ok).toBeFalse();
  record.offline = true;
  expect((await managedBoard(dir, tick, deps)).ok).toBeFalse();
  expect(record.tip).toBe(tip);
  expect(existsSync(join(dir, ".git/spec-board/outbox"))).toBeFalse();
});

test("unknown note extensions and conflicting authors survive a clear", async () => {
  const { dir, deps, record, note } = fixture();
  for (const ext of [{ extension: true }, { actor: { ...actor, ref: { ...claimant, id: "other" } } }]) {
    const prior = { ...phase, handoff: { by: claimant.id, note: "pending", at: now().toISOString(), ...ext } };
    const tip = seedRecord(record, { [path]: prior });
    const phaseVersion = blobVersion(serializeDoc(prior));
    expect((await managedBoard(dir, { ...note, phaseVersion, note: null }, deps)).ok).toBeFalse();
    expect(record.tip).toBe(tip);
  }
});

test("retrying an unrelated edit preserves both changes", async () => {
  const { dir, deps, record, note } = fixture();
  record.racerBeforeNextPush = () => seedRecord(record, { "other.json": { keep: true } });
  expect((await managedBoard(dir, note, deps)).ok).toBeTrue();
  expect(docOf(record, "other.json")).toEqual({ keep: true });
  expect(docOf(record, path)).toMatchObject({ handoff: { actor, note: note.note } });
});

test("a late local displacement reports the landed tip without releasing the winner", async () => {
  const { dir, deps, record, tick } = fixture();
  record.racerBeforeNextPush = () => tree.write(claimPath, "{}");
  const result = await managedBoard(dir, tick, deps);
  expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("landed at " + record.tip), attemptedBy: actor });
  expect(docOf(record, path)).toMatchObject({ tasks: [{ doneBySession: actor }] });
  expect(existsSync(join(dir, claimPath))).toBeTrue();
});
