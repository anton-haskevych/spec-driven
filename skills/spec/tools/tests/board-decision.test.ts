import { afterEach, beforeEach, expect, test } from "bun:test";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { applyBoardDecision } from "../runtime/codex/board-decision";
import { sessionDocPath } from "../sessions/session-doc";
import { approved, decisionFixture, denied, owner } from "./board-decision-fixture";
import { docOf, seedRecord } from "./fake-record";
import { sessionDoc } from "./record-factories";
import { claimant } from "./runtime-claim-factories";

let f: ReturnType<typeof decisionFixture>;
beforeEach(() => { f = decisionFixture(); });
afterEach(() => f.tree.cleanup());
const spec = specDocPath("alpha");
const stamp = sessionDocPath(claimant);
const phase = (verb: string, ...args: string[]) => ({ action: "phase" as const, spec: "alpha", args: ["phase", verb, "alpha", ...args] });

test("a field approved just before a disconnect cannot strand a receipt without a commit", async () => {
  const { record, target, deps, pending } = f;
  let approvals = 0;
  const result = await applyBoardDecision(target, owner, async () => {
    approvals++;
    record.offline = true;
    return approved;
  }, deps);
  expect(approvals).toBe(1);
  expect(result.kind).toBe("refused");
  expect(record.tip).toBe(target.expectedTip);
  expect(pending()).toBeEmpty();
});

test("a partial move is refused before approval and a complete move lands with its version and stamp", async () => {
  const { record, target, deps, pending } = f;
  const move = (id: string) => phase("move", "2.3", id, "--to", "3");
  let approvals = 0;
  const approve = async () => { approvals++; return approved; };
  expect((await applyBoardDecision(target, move("3.1"), approve, deps)).kind).toBe("refused");
  expect(approvals).toBe(0);
  expect(record.commits.size).toBe(1);
  expect(pending()).toBeEmpty();
  expect((await applyBoardDecision(target, move("2.4"), approve, deps)).kind).toBe("landed");
  expect(approvals).toBe(1);
  expect(record.commits.size).toBe(2);
  expect(docOf(record, phaseDocPath("alpha", "2"))).toMatchObject({ tasks: [{ id: "2.5" }] });
  expect(docOf(record, phaseDocPath("alpha", "3"))).toMatchObject({ tasks: [{}, {}, { id: "2.3" }, { id: "2.4" }] });
  expect(docOf(record, spec)).toMatchObject({ planVersion: 2 });
  expect(docOf(record, stamp)).toMatchObject({ ref: claimant, planVersion: 2 });
});

test("only the complete approved draft creates a plan, card, metadata and attributed open tasks", async () => {
  const { record, target, deps } = f;
  record.tip = undefined;
  const draft = { phases: [
    { id: "1", title: "Design", file: "phases/design.md", needs: [], tasks: ["Review"] },
    { id: "2", title: "Build", file: "phases/build.md", needs: ["1"], tasks: ["Implement"] },
  ] };
  const create = { action: "apply", spec: "alpha", draft, head: "a".repeat(40), guide: "# Alpha" } as const;
  const start = { ...target, expectedTip: null, planVersion: null };
  let reviews = 0;
  const approve = async () => { reviews++; return approved; };
  for (const patch of [{ deployed: "2026-12-01" }, { needs: ["4"] }, { needsDeployed: ["1"] }, { tasks: [{ done: true }] }]) {
    const bad = { phases: [{ ...draft.phases[0], ...patch }, draft.phases[1]] };
    expect((await applyBoardDecision(start, { ...create, draft: bad }, approve, deps)).kind).toBe("refused");
  }
  expect(reviews).toBe(0);
  expect(record.tip).toBeUndefined();
  const result = await applyBoardDecision(start, create, async scope => {
    reviews++;
    expect(scope.changes.some(file => file.path.startsWith("cards/"))).toBeTrue();
    expect(scope.changes.map(file => file.path)).toContain("meta.json");
    return approved;
  }, deps);
  expect(result.kind).toBe("landed");
  expect(docOf(record, spec)).toMatchObject({ planVersion: 1, phases: ["1", "2"], joinedFrom: create.head });
  expect(docOf(record, phaseDocPath("alpha", "2"))).toMatchObject({ needs: ["1"], tasks: [{ id: "2.1", done: false }] });
  expect(docOf(record, stamp)).toMatchObject({ ref: claimant, planVersion: 1 });
  expect((await applyBoardDecision({ ...start, expectedTip: record.tip! }, create, approve, deps)).kind).toBe("refused");
  expect(reviews).toBe(1);
});

test("task batch, split and dependency replacement each increment once, never mark deployed", async () => {
  const { target, deps, record } = f;
  const change = async (version: number, ...args: [string, ...string[]]) => {
    const pin = { ...target, planVersion: version, expectedTip: record.tip! };
    return (await applyBoardDecision(pin, phase(...args), async () => approved, deps)).kind;
  };
  expect(await change(1, "task", "2", "--add", "three", "--add", "six")).toBe("refused");
  expect(await change(1, "task", "2", "--add", "six", "--add", "seven")).toBe("landed");
  expect(await change(1, "task", "2", "--add", "eight")).toBe("refused");
  expect(await change(2, "split", "2", "Review", "--items", "b:4,8")).toBe("refused");
  expect(await change(2, "split", "2", "Review", "--items", "b:4,5")).toBe("landed");
  expect(docOf(record, phaseDocPath("alpha", "2a"))).toMatchObject({ tasks: [{ id: "2.6" }, { id: "2.7" }] });
  expect(await change(3, "set", "2", "--needs-deployed", "3")).toBe("refused");
  expect(await change(3, "set", "3", "--needs", "2a", "--needs-deployed", "2")).toBe("landed");
  expect(await change(4, "deployed", "3")).toBe("refused");
  const updated = docOf(record, phaseDocPath("alpha", "3"));
  expect(updated).toMatchObject({ needs: ["2a"], needsDeployed: ["2"] });
  expect(updated).not.toHaveProperty("deployed");
  expect(docOf(record, spec)).toMatchObject({ planVersion: 4 });
  expect(record.commits.size).toBe(4);
});

test("the four field shortcuts bind prior values to a board tip, leaving planVersion alone", async () => {
  const { record, deps, target } = f;
  for (const request of [
    owner, { ...owner, intent: { spec: "alpha", key: "focus", focus: "add", value: "must" } },
    { ...owner, intent: { spec: "alpha", key: "ship", value: "auto" } },
    { ...owner, prior: "active", intent: { spec: "alpha", key: "status", value: "paused" } },
  ] as const) {
    const pin = { ...target, expectedTip: record.tip! };
    expect((await applyBoardDecision(pin, request, async () => approved, deps)).kind).toBe("landed");
    expect((await applyBoardDecision(pin, request, async () => approved, deps)).kind).toBe("refused");
  }
  expect(record.commits.size).toBe(5);
  expect(docOf(record, spec)).toMatchObject({ owner: "Sam", focus: "must", ship: "auto", status: "paused", planVersion: 1 });
});

test.each(["generation", "writer", "source", "lease", "proposal", "decline", "board"])("changed %s cannot authorize a send", async reason => {
  const { record, target, deps, pending } = f;
  let approvals = 0;
  const result = await applyBoardDecision(target, owner, async scope => {
    approvals++;
    if (reason === "generation") deps.generation = crypto.randomUUID();
    if (reason === "writer") deps.boardSession.own.id = "other";
    if (reason === "source") deps.verifySource = () => denied;
    if (reason === "lease") deps.boardSession.verifyLease = () => denied;
    if (reason === "proposal") scope.changes.pop();
    if (reason === "board") record.landFromAnotherMachine([{ path: "other.json", text: "{}" }]);
    return reason === "decline" ? denied : approved;
  }, deps);
  expect(approvals).toBe(1);
  expect(result.kind).toBe("refused");
  expect(docOf(record, spec)).not.toHaveProperty("owner");
  expect(docOf(record, stamp)).toBeUndefined();
  expect(pending()).toBeEmpty();
});

test("one rejected lease spends the approval, even when the next read would see the same tip", async () => {
  const { record, target, deps, pending } = f;
  let pushes = 0;
  record.push = () => { pushes++; return { kind: "refused" }; };
  expect((await applyBoardDecision(target, owner, async () => approved, deps)).kind).toBe("failed");
  expect(pushes).toBe(1);
  expect(record.tip).toBe(target.expectedTip);
  expect(pending()).toBeEmpty();
});

test("a competing change between commit and push wins without any retarget or offline fallback", async () => {
  const { record, deps, target, pending } = f;
  let winner: string | undefined;
  record.racerBeforeNextPush = () => {
    winner = record.landFromAnotherMachine([{ path: "other.json", text: "{}" }]);
  };
  const request = phase("task", "2", "--add", "six", "--add", "seven");
  const result = await applyBoardDecision(target, request, async () => approved, deps);
  expect(result.kind).toBe("failed");
  expect(winner).toBeDefined();
  expect(record.tip).toBe(winner);
  expect(docOf(record, spec)).toMatchObject({ planVersion: 1 });
  expect(docOf(record, stamp)).toBeUndefined();
  expect(pending()).toBeEmpty();
});

test("a structural push without confirmation stays outside the field queue", async () => {
  const { record, deps, target, pending } = f;
  record.push = () => ({ kind: "offline", reason: "disconnected" });
  const result = await applyBoardDecision(target, phase("set", "3", "--needs", "none"), async () => approved, deps);
  expect(result.kind).toBe("offline");
  expect(record.tip).toBe(target.expectedTip);
  expect(pending()).toBeEmpty();
});

test("an invalid prior, status, layout or attempt to repurpose a session is refused before approval", async () => {
  const { target, deps, record } = f;
  let calls = 0;
  const approve = async () => { calls++; return approved; };
  const status = { ...owner, prior: "active", intent: { ...owner.intent, key: "status", value: "missing" } } as const;
  for (const request of [status, { ...owner, prior: "other" }, { ...owner, approved: true }]) {
    expect((await applyBoardDecision(target, request, approve, deps)).kind).toBe("refused");
  }
  const foreign = sessionDoc({ ...deps.facts, spec: "beta" });
  const expectedTip = seedRecord(record, { [stamp]: foreign });
  expect((await applyBoardDecision({ ...target, expectedTip }, owner, approve, deps)).kind).toBe("refused");
  expect(docOf(record, stamp)).toEqual(foreign);
  const newer = seedRecord(record, { "meta.json": { layout: 99 }, [stamp]: { ...foreign, spec: "alpha" } });
  expect((await applyBoardDecision({ ...target, expectedTip: newer }, owner, approve, deps)).kind).toBe("refused");
  expect(calls).toBe(0);
  expect(record.tip).toBe(newer);
});
