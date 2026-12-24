import { afterEach, beforeEach, expect, test } from "bun:test";
import { readClosePlan } from "../close/plan";
import { gitAt } from "../core/git";
import type { RunResult } from "../core/run";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import type { NoteIntent } from "../plan/ops/phase-state";
import { BOARD_LAYOUT, META_PATH, RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { fakeRecord, fakeRecordReadPort, seedRecord, type FakeRecord } from "./fake-record";
import { joinedDocs, phaseDoc, specDoc } from "./record-factories";
import { gitStub } from "./stub-runner";
import { clearUnsent, saveUnsent } from "./unsent-fixture";
import { createTree, JOINED_STUB, type Tree } from "./tree";

const now = new Date("2026-12-11T20:00:00Z");
const spec = "alpha";
let tree: Tree;
let record: FakeRecord;

beforeEach(() => {
  tree = createTree("close-plan-");
  tree.spec(spec, { "progress.md": JOINED_STUB });
  record = fakeRecord();
});
afterEach(() => { clearUnsent(gitAt(tree.root, gitStub({ commonDir: tree.root }))); tree.cleanup(); });

function observe(fetch = true, listing: Partial<RunResult> = { stdout: record.tip ? `${record.tip}\t${RECORD_REF}\n` : "" }) {
  const runner = gitStub({
    commonDir: tree.root,
    answers: [[["git", "ls-remote", "--refs", "origin", RECORD_REF], listing]],
  });
  return readClosePlan(gitAt(tree.root, runner), { projectDir: tree.root, spec, fetch, now, read: fakeRecordReadPort(record) });
}

test("a saved note stays separate from the published handoff, including changes queued after the plan read", () => {
  const prior = { by: "writer", at: now.toISOString(), note: "first" };
  const tip = seedRecord(record, joinedDocs(spec, [phaseDoc({ handoff: prior })], { layout: RECORD_LAYOUT }));
  const git = gitAt(tree.root, gitStub({ commonDir: tree.root }));
  const args: NoteIntent = { ...prior, spec, phase: "1", note: "second" };
  const queue = () => saveUnsent(git, { command: "note", args });
  const before = observe();
  const n = queue();
  const after = observe();
  for (const result of [before, after]) {
    if (!result.ok) throw new Error(result.reason);
    expect(result.value.plans.joined(spec)?.phases[0]?.handoff).toEqual(prior);
    expect(result.value.readBoard()).toEqual({ ok: true, value: { n, state: "unsent" } });
  }
  expect(record.tip).toBe(tip);
});

test("a joined stub cannot use its frozen files if the board is absent, incomplete, mismatched or too new", () => {
  expect(observe().ok).toBe(false);
  seedRecord(record, { [specDocPath(spec)]: specDoc({ name: spec }) });
  expect(observe().ok).toBe(false);
  seedRecord(record, { [phaseDocPath(spec, "1")]: phaseDoc({ id: "2" }) });
  expect(observe().ok).toBe(false);
  seedRecord(record, { ...joinedDocs(spec, [phaseDoc()]), [META_PATH]: { layout: BOARD_LAYOUT + 1 } });
  expect(observe().ok).toBe(false);
});

test("disabled board reads never fetch or certify a cached joined plan", () => {
  record.tracking = seedRecord(record, joinedDocs(spec, [phaseDoc()]));
  expect(observe(false).ok).toBe(false);
  expect(record.fetches).toBe(0);
});

test("file plans work with the board off or an absent board confirmed on origin", () => {
  tree.spec(spec, { "progress.md": "# Alpha\n" });
  for (const fetch of [false, true]) {
    const result = observe(fetch);
    if (!result.ok) throw new Error(result.reason);
    expect(result.value.readBoard()).toEqual({ ok: true, value: undefined });
  }
  expect(record.fetches).toBe(1);
});

test("failed, missing, wrong or ambiguous final origin listings cannot confirm the plan", () => {
  const tip = seedRecord(record, joinedDocs(spec, [phaseDoc()]));
  const line = `${tip}\t${RECORD_REF}\n`;
  for (const listing of [{ code: 1, stdout: line }, { stdout: "" }, { stdout: `${tip}\trefs/heads/other\n` }, { stdout: line + line }]) {
    const result = observe(true, listing);
    if (!result.ok) throw new Error(result.reason);
    expect(result.value.readBoard().ok).toBe(false);
  }
});
