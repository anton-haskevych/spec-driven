import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { specDocPath, validateRecordDoc } from "../plan/kinds";
import { fieldPlan } from "../plan/ops/field";
import { flushOutbox, listOutbox, sendIntent } from "../record/outbox";
import { applyBoardDecision } from "../runtime/codex/board-decision";
import { sessionDocPath } from "../sessions/session-doc";
import { approved, decisionFixture, denied, owner } from "./board-decision-fixture";
import { docOf, fakeRecord, seedRecord } from "./fake-record";
import { joinedDocs, phaseDoc } from "./record-factories";
import { claimant } from "./runtime-claim-factories";
import { createTree } from "./tree";

test("a landed retry cannot retire a receipt with an unverifiable earlier link", async () => {
  const tree = createTree("record-decision-");
  try {
    const record = fakeRecord();
    seedRecord(record, joinedDocs("alpha", [phaseDoc()]));
    const sources = [claimant.source];
    const actor = { ref: claimant, host: hostname() };
    const args = { spec: "alpha", key: "owner", value: "Sam", expected: null } as const;
    const intent = { session: claimant.id, actor, command: "field", args };
    const runners = { field: () => fieldPlan(args) };
    const boardSession = { own: claimant, sources, verifyLease: () => ({ ok: true, value: true } as const) };
    const options = { boardSession, validate: validateRecordDoc };
    const push = record.push;
    let sends = 0;
    record.push = (sha, lease) => {
      if (++sends === 2) expect(push(sha, lease).kind).toBe("pushed");
      return { kind: "offline", reason: "reply lost" };
    };
    record.includesAttempt = (tip, sha, marker) => record.commits.get(sha)?.message.endsWith("\n\n" + marker)
      ? { ok: true, value: tip === sha } : { ok: false, reason: "unverified link" };
    const flush = () => flushOutbox(record, tree.root, runners, options);
    expect(await sendIntent(record, tree.root, intent, runners, options, new Date())).toMatchObject({ kind: "queued" });
    expect(await flush()).toMatchObject({ kind: "offline" });
    const tip = record.tip;
    const file = join(tree.root, "1.json");
    const original = readFileSync(file, "utf8");
    const entry = listOutbox(tree.root, sources)[0];
    if (!entry?.attempt?.previous) throw Error("missing retry receipt");
    entry.attempt.previous.unshift("b".repeat(40));
    const corrupted = JSON.stringify(entry);
    writeFileSync(file, corrupted);
    expect(await flush()).toMatchObject({ sent: 0, pending: 1 });
    expect(readFileSync(file, "utf8")).toBe(corrupted);
    writeFileSync(file, original);
    expect(await flush()).toMatchObject({ sent: 1, pending: 0 });
    expect(record.tip).toBe(tip);
    expect(sends).toBe(2);
  } finally { tree.cleanup(); }
});

const replay = { ...owner, action: "replay", n: 1 } as const;
const spec = specDocPath("alpha");
const stamp = sessionDocPath(claimant);
type Fixture = ReturnType<typeof decisionFixture>;

async function interrupt(f: Fixture, accepted = false) {
  const { record, deps, target, pending } = f;
  const push = record.push;
  record.push = (sha, lease) => {
    if (accepted) expect(push(sha, lease).kind).toBe("pushed");
    return { kind: "offline", reason: "unconfirmed" };
  };
  const result = await applyBoardDecision(target, owner, async () => approved, deps);
  record.push = push;
  expect(result).toMatchObject({ kind: "queued", pending: 1 });
  expect(pending()).toMatchObject([{ session: claimant.id, actor: { ref: claimant }, args: { ...owner.intent, expected: null } }]);
  expect(pending()[0]?.attempt).toBeDefined();
  return join(f.dir, "1.json");
}

function compete({ record, target }: Fixture, patch: Record<string, string>) {
  const before = docOf(record, spec);
  if (!before || typeof before !== "object") throw Error("invalid fixture");
  const expectedTip = seedRecord(record, { [spec]: { ...before, ...patch } });
  return { ...target, expectedTip };
}

test("only the original editor can retry the approved field after another change", async () => {
  const f = decisionFixture();
  try {
    const { record, deps, pending, target } = f;
    const file = await interrupt(f);
    const original = readFileSync(file, "utf8");
    const pin = compete(f, { status: "paused" });
    const peer = { ...claimant, id: "peer" };
    const other = { ...deps, facts: { ...deps.facts, ref: peer }, boardSession: { ...deps.boardSession, own: peer },
      env: { CODEX_THREAD_ID: peer.id } };
    let approvals = 0;
    const approve = async () => { approvals++; return approved; };
    expect((await applyBoardDecision(pin, replay, approve, other)).kind).toBe("refused");
    expect((await applyBoardDecision(target, replay, approve, deps)).kind).toBe("refused");
    expect((await applyBoardDecision(pin, owner, approve, deps)).kind).toBe("refused");
    expect(approvals).toBe(0);
    expect(readFileSync(file, "utf8")).toBe(original);
    expect((await applyBoardDecision(pin, replay, approve, deps)).kind).toBe("reconciled");
    expect(approvals).toBe(1);
    expect(docOf(record, spec)).toMatchObject({ status: "paused", owner: "Sam" });
    expect(docOf(record, stamp)).toBeUndefined();
    expect(pending()).toBeEmpty();
    const landed = record.tip;
    expect((await applyBoardDecision(pin, replay, approve, deps)).kind).toBe("refused");
    expect(record.tip).toBe(landed);
  } finally { f.tree.cleanup(); }
});

test("a lost reply followed by another editor's owner change can retire only the receipt", async () => {
  const f = decisionFixture();
  try {
    await interrupt(f, true);
    const pin = compete(f, { owner: "Joan" });
    const prior = docOf(f.record, stamp);
    const result = await applyBoardDecision(pin, replay, async scope => {
      expect(scope.landed).toBeTrue();
      expect(scope.changes).toBeEmpty();
      return approved;
    }, f.deps);
    expect(result.kind).toBe("reconciled");
    expect(f.record.tip).toBe(pin.expectedTip);
    expect(docOf(f.record, stamp)).toEqual(prior);
    expect(docOf(f.record, spec)).toMatchObject({ owner: "Joan" });
    expect(f.pending()).toBeEmpty();
  } finally { f.tree.cleanup(); }
});

test("a competing owner stays published and a refusal needs separate approval to retire", async () => {
  const f = decisionFixture();
  try {
    const file = await interrupt(f);
    const original = readFileSync(file, "utf8");
    const pin = compete(f, { owner: "Joan" });
    const keep = { ...replay, action: "keep-pending" } as const;
    const drop = { ...replay, action: "keep-published" } as const;
    const approve = async () => approved;
    expect((await applyBoardDecision(pin, replay, approve, f.deps)).kind).toBe("refused");
    expect((await applyBoardDecision(pin, drop, approve, f.deps)).kind).toBe("refused");
    expect((await applyBoardDecision(pin, keep, async () => denied, f.deps)).kind).toBe("refused");
    expect(readFileSync(file, "utf8")).toBe(original);
    const marked = await applyBoardDecision(pin, keep, async scope => {
      expect(scope.published).toBe("Joan");
      expect(scope.changes).toBeEmpty();
      return approved;
    }, f.deps);
    expect(marked.kind).toBe("conflict");
    expect(f.pending()[0]?.refused).toContain("changed");
    expect((await applyBoardDecision(pin, drop, async () => denied, f.deps)).kind).toBe("refused");
    expect(f.pending()).toHaveLength(1);
    expect((await applyBoardDecision(pin, drop, approve, f.deps)).kind).toBe("kept-published");
    expect(f.pending()).toBeEmpty();
    expect(f.record.tip).toBe(pin.expectedTip);
    expect(docOf(f.record, spec)).toMatchObject({ owner: "Joan" });
  } finally { f.tree.cleanup(); }
});

test.each(["approval", "flush"])("a replaced receipt during %s cannot be retired", async when => {
  const f = decisionFixture();
  try {
    const file = await interrupt(f, true);
    const pin = { ...f.target, expectedTip: f.record.tip! };
    const replacement = readFileSync(file, "utf8") + "\n";
    const fetch = f.record.fetchTip;
    f.record.fetchTip = () => {
      if (when === "flush" && f.pending().length && existsSync(join(f.dir, "flush.lock"))) writeFileSync(file, replacement);
      return fetch();
    };
    const result = await applyBoardDecision(pin, replay, async () => {
      if (when === "approval") writeFileSync(file, replacement);
      return approved;
    }, f.deps);
    expect(result.kind).toBe("refused");
    expect(readFileSync(file, "utf8")).toBe(replacement);
    expect(f.record.tip).toBe(pin.expectedTip);
  } finally { f.tree.cleanup(); }
});

test.each(["author", "tree", "branch", "rejoin"])("a changed %s cannot inherit the queued approval", async reason => {
  const f = decisionFixture();
  try {
    const file = await interrupt(f);
    const original = readFileSync(file, "utf8");
    const { deps } = f;
    if (reason === "author") deps.facts.who = "Other";
    if (reason === "tree") deps.facts.tree = "elsewhere";
    if (reason === "branch") deps.facts.branch = "feature";
    const pin = reason === "rejoin" ? compete(f, { joinedFrom: "c".repeat(40) }) : f.target;
    let calls = 0;
    const result = await applyBoardDecision(pin, replay, async () => { calls++; return approved; }, deps);
    expect(calls).toBe(0);
    expect(result.kind).toBe("refused");
    expect(f.record.tip).toBe(pin.expectedTip);
    expect(readFileSync(file, "utf8")).toBe(original);
  } finally { f.tree.cleanup(); }
});

test("a second disconnect reports the still queued field with both attempts", async () => {
  const f = decisionFixture();
  try {
    await interrupt(f);
    const first = f.pending()[0]!.attempt!.commit;
    f.record.push = () => ({ kind: "offline", reason: "still offline" });
    const result = await applyBoardDecision(f.target, replay, async () => approved, f.deps);
    expect(result).toMatchObject({ kind: "queued", pending: 1 });
    expect(f.pending()).toMatchObject([{ attempt: { previous: [first] }, actor: { ref: claimant } }]);
    expect(f.record.tip).toBe(f.target.expectedTip);
  } finally { f.tree.cleanup(); }
});
