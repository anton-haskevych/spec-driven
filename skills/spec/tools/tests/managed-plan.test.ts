import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { writeManagedPlan, type ManagedPlanRequest } from "../commands/managed-plan";
import { phaseDocPath, prDocPath, questionDocPath, specDocPath } from "../plan/kinds";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { outboxDir, listOutbox } from "../record/outbox";
import type { BoardSession } from "../sessions/board-writer";
import { sessionDocPath } from "../sessions/session-doc";
import { fakeCheckout, type FakeCheckout } from "./command-deps";
import { docOf, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, sessionDoc, task } from "./record-factories";
import { claimant, claudeSource } from "./runtime-claim-factories";
import { createTree, joinedFiles, withSettings, type Tree } from "./tree";

const spec = "alpha";
const path = specDocPath(spec);
const one = phaseDocPath(spec, "1");
const two = phaseDocPath(spec, "2");
const actor = sessionDocPath(claimant);
const peer = { ...claimant, source: claudeSource };
const phases = [phaseDoc(), phaseDoc({ id: "2", needs: ["1"] })];
const original = joinedDocs(spec, phases, { layout: RECORD_LAYOUT, owner: "spec-tests" });
const add = { spec, phase: "1", action: "add", texts: ["Test it"] } as const;
const at = () => new Date("2026-12-11T12:00:00Z");
let tree: Tree;
let checkout: FakeCheckout;
let boardSession: BoardSession;
let tip: string;
beforeEach(() => {
  tree = createTree("managed-plan-");
  joinedFiles(tree, phases);
  withSettings(tree);
  checkout = fakeCheckout({ commonDir: join(tree.root, ".git") });
  boardSession = { own: claimant, sources: [claimant.source, peer.source], verifyLease: () => ({ ok: true, value: true }) };
  tip = seedRecord(checkout.record, { [META_PATH]: { layout: RECORD_LAYOUT }, ...original });
});
afterEach(() => tree.cleanup());

function run(request: ManagedPlanRequest, env = { CODEX_THREAD_ID: claimant.id }) {
  return writeManagedPlan(tree.root, request, { ...checkout, boardSession, env, now: at });
}
function request(expectedTip = tip): ManagedPlanRequest {
  return { action: "plan", command: "task", expectedTip, intent: { ...add, texts: [...add.texts] } };
}

test("tasks preserve extension fields, session attribution and an equal-ID peer", async () => {
  const { record } = checkout;
  const other = sessionDoc({ ref: peer });
  const extended = { ...task(), extension: { future: true } };
  const expectedTip = seedRecord(record, {
    [sessionDocPath(peer)]: other,
    [path]: { ...original[path], future: "preserved" },
    [one]: { ...phases[0], tasks: [extended], extra: 42 },
  });
  expect(await run(request(expectedTip))).toMatchObject({ ok: true, value: { kind: "landed", sha: record.tip } });
  expect(docOf(record, path)).toMatchObject({ planVersion: 2, future: "preserved" });
  expect(docOf(record, one)).toMatchObject({ extra: 42, tasks: [extended, task({ id: "1.2", text: "Test it" })] });
  expect(docOf(record, actor)).toMatchObject({ ref: claimant, host: hostname(), who: "spec-tests", spec, planVersion: 2 });
  expect(docOf(record, sessionDocPath(peer))).toEqual(other);
});

test("field, edge and PR changes share the plan policy and no-op without another stamp", async () => {
  const { record } = checkout;
  const base = { action: "plan", command: "set", expectedTip: tip } as const;
  const invalid = { spec, phase: "1", fields: { needs: ["2"] } };
  expect(await run({ ...base, intent: invalid })).toMatchObject({ ok: false, reason: expect.stringContaining("cycle") });
  expect(record.tip).toBe(tip);
  const fields = { needs: [], sameFilesAs: ["1"], needsDeployed: ["1"], title: "Ship", outcome: "Read it", pr: "B" };
  const intent = { spec, phase: "2", fields };
  const result = await run({ ...base, intent });
  if (!result.ok || result.value.kind !== "landed") throw Error(JSON.stringify(result));
  const expectedTip = result.value.sha;
  expect(docOf(record, two)).toMatchObject(fields);
  expect(docOf(record, prDocPath(spec, "B"))).toMatchObject({ group: "B" });
  expect(await run({ ...base, intent, expectedTip })).toMatchObject({ ok: true, value: { kind: "unchanged" } });
  expect(record.tip).toBe(expectedTip);
});

test("the last open task cannot leave a phase whose question is unanswered", async () => {
  const { record } = checkout;
  const move = (expectedTip: string): ManagedPlanRequest =>
    ({ action: "plan", command: "move", expectedTip, intent: { spec, tasks: ["1.1"], to: "2" } });
  const asked = seedRecord(record, { [questionDocPath(spec, "q1")]: questionDoc({ about: "alpha#1" }) });
  expect(await run(move(asked))).toMatchObject({ ok: false });
  expect(record.tip).toBe(asked);
  const answered = seedRecord(record, { [questionDocPath(spec, "q1")]: questionDoc({ about: "alpha#1",
    answer: { text: "yes", by: "anton", at: "2026-11-13T10:00:00-08:00" } }) });
  expect(await run(move(answered))).toMatchObject({ ok: true });
});

test("add and split require prewritten prose and move keeps the task ID", async () => {
  const { record } = checkout;
  const base = { action: "plan", expectedTip: tip } as const;
  const intent = { spec, title: "Read", edges: { needs: ["2"] }, tasks: ["Read it"] };
  const file = "docs/specs/alpha/phases/phase-3-read.md";
  expect((await run({ ...base, command: "add", intent })).ok).toBeFalse();
  expect(record.tip).toBe(tip);
  tree.write(file, "Read\n");
  expect((await run({ ...base, command: "add", intent })).ok).toBeTrue();
  expect(readFileSync(join(tree.root, file), "utf8")).toBe("Read\n");
  const split = { spec, id: "3", titles: ["Check"], items: [[1]] };
  tree.write("docs/specs/alpha/phases/phase-3a-check.md", "Check\n");
  expect((await run({ ...base, command: "split", expectedTip: record.tip ?? "", intent: split })).ok).toBeTrue();
  const move = { spec, tasks: ["3.1"], from: "3a", to: "1" };
  expect((await run({ ...base, command: "move", expectedTip: record.tip ?? "", intent: move })).ok).toBeTrue();
  expect(docOf(record, one)).toMatchObject({ tasks: [task(), task({ id: "3.1", text: "Read it" })] });
  expect(docOf(record, path)).toMatchObject({ planVersion: 4, phases: ["1", "2", "3", "3a"] });
});

test("no completed or approval-bearing task can be retargeted, reworded or dropped", async () => {
  const { record } = checkout;
  const question = questionDoc({ kind: "gate", about: "alpha#1:1.1", answer: { by: "owner", text: "yes", at: at().toISOString() } });
  for (const docs of [
    { [one]: phaseDoc({ tasks: [task({ done: true })] }) },
    { [one]: phaseDoc({ tasks: [task({ text: "Gate: ship?" })] }) },
    { [one]: phaseDoc(), [questionDocPath(spec, "q1")]: question },
  ]) {
    const expectedTip = seedRecord(record, docs);
    const base = { action: "plan", expectedTip } as const;
    const target = { spec, phase: "1", task: "1.1" };
    expect((await run({ ...base, command: "task", intent: { ...target, action: "edit", text: "Ship more" } })).ok).toBeFalse();
    expect((await run({ ...base, command: "task", intent: { ...target, action: "drop" } })).ok).toBeFalse();
    expect((await run({ ...base, command: "move", intent: { spec, tasks: ["1.1"], to: "2" } })).ok).toBeFalse();
    expect(record.tip).toBe(expectedTip);
  }
});

test("stale pins, wrong identity, extra authority, incomplete plans and incompatible layouts do not write", async () => {
  const { record } = checkout;
  const forged = { ...request(), actor: peer };
  expect((await run(forged)).ok).toBeFalse();
  expect((await run(request(), { CODEX_THREAD_ID: "other" })).ok).toBeFalse();
  expect((await run(request("stale"))).ok).toBeFalse();
  expect(record.tip).toBe(tip);
  const validSession = sessionDoc({ ref: claimant, tree: basename(tree.root), who: "spec-tests", host: hostname() });
  for (const docs of [
    { [path]: { ...original[path], owner: "someone else" } },
    { [actor]: { ...validSession, host: "other" } },
    { [actor]: { ...validSession, spec: "other" } },
    { [actor]: { ...validSession, lastWriteAt: "2027-01-01T00:00:00Z" } },
    { [one]: phaseDoc({ id: "9" }) },
    { [path]: { ...original[path], layout: RECORD_LAYOUT - 1 } },
    { [META_PATH]: { layout: RECORD_LAYOUT - 1 } },
    { [META_PATH]: { layout: RECORD_LAYOUT + 1 } },
    { [questionDocPath(spec, "q1")]: {} },
  ]) {
    const expectedTip = seedRecord(record, { ...original, [actor]: validSession, [META_PATH]: { layout: RECORD_LAYOUT }, ...docs });
    expect((await run(request(expectedTip))).ok).toBeFalse();
    expect(record.tip).toBe(expectedTip);
  }
  const fresh = seedRecord(record, { [questionDocPath(spec, "q1")]: questionDoc({ about: "alpha#1" }) });
  expect((await run(request(fresh))).ok).toBeTrue();
});

test("a race with another author never rebases an edit onto their replacement", async () => {
  const { record } = checkout;
  record.racerBeforeNextPush = () => { seedRecord(record, { [one]: phaseDoc({ tasks: [] }) }); };
  expect(await run(request())).toMatchObject({ ok: false, reason: expect.stringContaining("board changed") });
  expect(docOf(record, one)).toMatchObject({ tasks: [] });
  expect(docOf(record, actor)).toBeUndefined();
});

test("generation and local files are rechecked immediately before push", async () => {
  const { record } = checkout;
  boardSession.verifyLease = () => record.commits.size > 1 ? { ok: false, reason: "generation changed" } : { ok: true, value: true };
  expect(await run(request())).toMatchObject({ ok: false, reason: "generation changed" });
  boardSession.verifyLease = () => ({ ok: true, value: true });
  const commit = record.commit;
  record.commit = (...args) => {
    rmSync(join(tree.root, "docs/specs/alpha/phases/phase-1.md"));
    return commit(...args);
  };
  expect((await run(request())).ok).toBeFalse();
  expect(record.tip).toBe(tip);
});

test("offline plans never replay blindly, and pending work or a file plan stays untouched", async () => {
  const { record } = checkout;
  record.offline = true;
  expect(await run(request())).toMatchObject({ ok: false, reason: expect.stringContaining("not queued") });
  expect(listOutbox(outboxDir(join(tree.root, ".git")))).toHaveLength(0);
  record.offline = false;
  const progress = tree.write("docs/specs/alpha/progress.md", "file plan");
  expect((await run(request())).ok).toBeFalse();
  expect(readFileSync(progress, "utf8")).toBe("file plan");
  joinedFiles(tree, phases);
  const pending = tree.write(".git/spec-board/outbox/pending.json", "pending");
  expect((await run(request())).ok).toBeFalse();
  expect(readFileSync(pending, "utf8")).toBe("pending");
  expect(record.tip).toBe(tip);
});
