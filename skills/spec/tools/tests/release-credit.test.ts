import { describe, expect, test } from "bun:test";
import { joinedActivity } from "../board/joined-activity";
import { groupDelivered } from "../crew/completion";
import { deliveryOf, phaseMerged, phaseShipped, phasesToShip, type MergeEvidence } from "../plan/delivery-history";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { deliveryBranch, type PrDoc } from "../plan/docs/pr-doc";
import { phaseDocPath, prDocPath, validateRecordDoc } from "../plan/kinds";
import { mergeProofPlan, owedMerges } from "../plan/merge-proof";
import { continuePlan, unfinishedGroups } from "../plan/ops/continue-branch";
import { phaseStage } from "../plan/phase-stage";
import { prSyncPlan, readSpecPrDocs, type PrObserved } from "../plan/pr-sync";
import { planSourceOf } from "../plan/read-plans";
import { readWritablePlan } from "../plan/state-source";
import { planWrites, type RecordOp } from "../record/plan-writes";
import { viewWith, type RecordView } from "../record/view";
import type { RecordPlan } from "../record/write";
import { specNode } from "./factories";
import { viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, prDoc, task } from "./record-factories";

const SPEC = "checkout";
const sha = (mark: string) => mark.repeat(40).slice(0, 40);
const commitOf = (id: string) => sha(Buffer.from(id).toString("hex"));

// A spec with a shared branch whose releases are squash-merged: each head holds only what was built since the last cut.
class Board {
  view: RecordView;
  private heads = new Map<string, string[]>();
  private onMain = new Set<string>();
  private built: string[] = [];
  readonly evidence: MergeEvidence = {
    onDefault: (commit) => (this.onMain.has(commit) ? "yes" : "no"),
    inHead: (commit, { head }) => (commit === head || this.heads.get(head)?.includes(commit) ? "yes" : this.heads.has(head) ? "no" : "unknown"),
  };

  constructor(phases: PhaseDoc[]) {
    const groups = [...new Set(phases.flatMap((phase) => phase.pr ?? []))];
    this.view = viewOf({
      ...joinedDocs(SPEC, phases, { layout: 5, specBranch: { cutFrom: sha("0"), shipAlone: [] } }),
      ...Object.fromEntries(groups.map((group) => [prDocPath(SPEC, group), prDoc({ group })])),
      [prDocPath(SPEC, "default")]: prDoc({ group: "default", branch: "feat/checkout" }),
    });
  }

  apply(plan: RecordPlan): "unchanged" | "written" {
    const planned = plan(this.view);
    if ("unchanged" in planned) return "unchanged";
    if ("refused" in planned) throw new Error(planned.refused);
    const written = planWrites(this.view, planned.ops, validateRecordDoc);
    if (written.kind !== "planned") throw new Error(JSON.stringify(written));
    this.view = viewWith(this.view, written.changes);
    return "written";
  }

  plan = () => readWritablePlan(this.view, SPEC)!;
  docs = () => readSpecPrDocs(this.view, SPEC);
  phase = (id: string) => this.plan().phases.find((phase) => phase.id === id)!;
  stage = (id: string) => phaseStage(this.phase(id), this.docs(), false);
  prsOf = (id: string) => this.phase(id).merges?.map(({ number, tasks }) => ({ number, tasks })) ?? [];

  edit(id: string, tasks: PhaseDoc["tasks"]) {
    const ops: RecordOp[] = [{ op: "update", path: phaseDocPath(SPEC, id), patch: { tasks } }];
    this.apply(() => ({ ops }));
  }

  close(taskId: string, doneAt: string, evidence = `${commitOf(taskId)} on origin/feat/checkout-pr-x`) {
    const id = taskId.split(".")[0]!;
    this.built.push(commitOf(taskId));
    this.edit(id, this.phase(id).tasks.map((each) => (each.id === taskId ? { ...each, done: true, evidence, doneAt } : each)));
  }

  add = (taskId: string) => this.edit(taskId.split(".")[0]!, [...this.phase(taskId.split(".")[0]!).tasks, task({ id: taskId })]);

  open(number: number, membership = true): PrObserved {
    const head = sha(`${number}a`);
    this.heads.set(head, [...this.built]);
    const cut = this.plan().spec.specBranch!;
    const seen: PrObserved = { number, branch: deliveryBranch(SPEC, cut), base: "main", state: "open", headRefOid: head };
    const delivery = membership ? deliveryOf(this.plan().phases, { number, head, base: "main" }, this.evidence) : undefined;
    this.apply(prSyncPlan([{ spec: SPEC, seen, ...(delivery && { delivery }) }], () => false));
    return seen;
  }

  merge(seen: PrObserved, endedAt: string): PrObserved {
    const mergedSha = sha(`${seen.number}b`);
    this.onMain.add(mergedSha);
    this.built = [];
    return { ...seen, state: "merged", mergedSha, endedAt };
  }

  record = (seen: PrObserved) => this.apply(prSyncPlan([{ spec: SPEC, seen }], () => false));

  // What an ordinary board read finds and writes.
  readProofs(endedAt?: string) {
    const plans = planSourceOf({ kind: "read", view: this.view, live: true });
    const folder = { name: SPEC, dir: `/nowhere/${SPEC}` };
    const owed = owedMerges({ states: new Map([[SPEC, plans.state(folder)]]), nodes: new Map([[SPEC, specNode({ spec: folder, phases: plans.marks(SPEC) ?? [] })]]), joined: plans.joined, prs: plans.prs }, this.evidence, () => endedAt);
    if (owed.length) this.apply(mergeProofPlan(owed, this.evidence));
    return owed.map(({ number, phases }) => ({ number, phases }));
  }

  continueFrom(cutFrom: string, endedAt?: string) {
    this.apply(continuePlan({ spec: SPEC, cutFrom, isolated: true, shipAlone: [] }, this.plan(), this.docs(), endedAt));
  }
}

const lane = (id: string, pr: string, tasks = [`${id}.1`]) => phaseDoc({ id, pr, tasks: tasks.map((each) => task({ id: each })) });

test("lanes A, B, A, C, A over three releases: every phase stays with the release that shipped it", () => {
  const board = new Board([lane("1", "A"), lane("2", "B"), lane("3", "A"), lane("4", "C"), lane("5", "A")]);
  board.close("1.1", "2026-12-01T08:00:00Z");
  board.close("2.1", "2026-12-01T09:00:00Z");
  // Opened by a version that saved no membership, merged on github.com, recorded without proof. Nobody waits for it.
  const first = board.merge(board.open(20, false), "2026-12-01T12:00:00Z");
  board.record(first);
  expect(board.readProofs("2026-12-01T12:00:00Z")).toEqual([{ number: 20, phases: ["1", "2"] }]);
  expect(board.readProofs("2026-12-01T12:00:00Z")).toEqual([]);
  board.continueFrom(sha("c1"));
  expect(["1", "2", "3"].map(board.stage)).toEqual(["merged", "merged", "todo"]);

  board.close("3.1", "2026-12-02T08:00:00Z");
  board.close("4.1", "2026-12-02T09:00:00Z");
  expect(board.stage("3")).toBe("built");
  const second = board.open(21);
  expect(board.docs().find(({ group }) => group === "default")?.delivery?.phases.map(({ id }) => id)).toEqual(["3", "4"]);
  board.record(board.merge(second, "2026-12-02T12:00:00Z"));
  board.readProofs();
  board.continueFrom(sha("c2"));

  board.close("5.1", "2026-12-03T08:00:00Z");
  board.record(board.merge(board.open(22), "2026-12-03T12:00:00Z"));
  board.readProofs();

  expect(Object.fromEntries(["1", "2", "3", "4", "5"].map((id) => [id, board.prsOf(id).map(({ number }) => number)]))).toEqual({ 1: [20], 2: [20], 3: [21], 4: [21], 5: [22] });
  expect(board.docs().filter(({ group }) => /^pr\d/.test(group)).map(({ number }) => number)).toEqual([20, 21]);
});

describe("a shipped phase with a new task", () => {
  function shippedThenGrown() {
    const board = new Board([lane("1", "A"), lane("2", "A")]);
    board.close("1.1", "2026-12-01T08:00:00Z");
    board.record(board.merge(board.open(20), "2026-12-01T12:00:00Z"));
    board.readProofs();
    board.continueFrom(sha("c1"));
    board.add("1.2");
    return board;
  }
  const trees = [{ path: "/trees/a", branch: "feat/checkout-pr-x" }];
  const activity = (board: Board) => joinedActivity([board.plan()], trees, () => board.docs());

  test("isn't in progress until someone works on that task, and only that task ships next", () => {
    const board = shippedThenGrown();
    expect(board.stage("1")).toBe("todo");
    expect(activity(board).size).toBe(0);
    board.close("1.2", "2026-12-02T08:00:00Z");
    expect(board.stage("1")).toBe("built");
    board.record(board.merge(board.open(21), "2026-12-02T12:00:00Z"));
    board.readProofs();
    expect(board.prsOf("1")).toEqual([{ number: 20, tasks: ["1.1"] }, { number: 21, tasks: ["1.2"] }]);
    expect(board.stage("1")).toBe("merged");
  });

  test("a check or an approval added later owes no release", () => {
    const board = shippedThenGrown();
    board.edit("1", [...board.phase("1").tasks.slice(0, 1), task({ id: "1.3", text: "Gate: seen working", done: true, evidence: "Anton, today" })]);
    expect(phaseMerged(board.phase("1"))).toBe(true);
    expect(board.stage("1")).toBe("merged");
  });
});

test("work half done at the merge gets credit for the half that was in it", () => {
  const board = new Board([lane("1", "A", ["1.1", "1.2"])]);
  board.close("1.1", "2026-12-01T08:00:00Z");
  board.record(board.merge(board.open(20), "2026-12-01T12:00:00Z"));
  board.close("1.2", "2026-12-01T13:00:00Z");
  board.readProofs("2026-12-01T12:00:00Z");
  expect(board.prsOf("1")).toEqual([{ number: 20, tasks: ["1.1"] }]);
  expect(phaseShipped(board.phase("1"), board.docs())).toBe(false);
});

test("a phase finished after its group's PR merged is still to ship, and its lane goes on", () => {
  const board = new Board([lane("1", "A"), lane("2", "B")]);
  board.close("1.1", "2026-12-01T08:00:00Z");
  board.record(board.merge(board.open(20), "2026-12-01T12:00:00Z"));
  board.readProofs();
  board.close("2.1", "2026-12-01T13:00:00Z");
  const source = { plan: board.plan(), docs: board.docs(), rows: [] };
  const doc = (group: string) => board.docs().find((each) => each.group === group);
  expect(board.stage("2")).toBe("built");
  expect([groupDelivered(doc("A"), [{ id: "1" }], source), groupDelivered(doc("B"), [{ id: "2" }], source)]).toEqual([true, false]);
  board.continueFrom(sha("c1"));
  expect([doc("A")?.state, doc("B")?.state]).toEqual(["merged", "not-opened"]);
});

test("a lane that sat out a release goes on after the next one", () => {
  const board = new Board([lane("1", "A"), lane("2", "B"), lane("3", "C")]);
  board.close("1.1", "2026-12-01T08:00:00Z");
  board.record(board.merge(board.open(20), "2026-12-01T12:00:00Z"));
  board.readProofs();
  board.continueFrom(sha("c1"));
  board.close("2.1", "2026-12-02T08:00:00Z");
  board.record(board.merge(board.open(21), "2026-12-02T12:00:00Z"));
  board.readProofs();
  board.add("1.2");
  board.continueFrom(sha("c2"));
  expect(board.docs().find(({ group }) => group === "A")?.state).toBe("not-opened");
  expect(board.prsOf("1")).toEqual([{ number: 20, tasks: ["1.1"] }]);
});

test("an open task on a deployed phase asks for no release, one added before the deploy does", () => {
  const added = phaseDoc({ pr: "A", tasks: [task({ done: true }), task({ id: "1.2" })], merges: [{ number: 20, head: sha("20a"), mergedSha: sha("20b"), tasks: ["1.1"] }] });
  const asks = (phase: PhaseDoc) => {
    const board = new Board([phase]);
    return [phasesToShip(board.plan().phases, board.plan(), board.docs()).length, unfinishedGroups(board.plan(), board.docs()).size];
  };
  expect([asks(added), asks({ ...added, deployed: "2026-12-02" })]).toEqual([[1, 1], [0, 0]]);
});

test("a shipped phase with a task nobody can prove stays with the PR that shipped it when its lane goes on", () => {
  const board = new Board([lane("1", "A", ["1.1", "1.2"]), lane("2", "A")]);
  board.close("1.1", "2026-12-01T08:00:00Z");
  board.close("1.2", "2026-12-01T09:00:00Z", "done by hand");
  board.record(board.merge(board.open(20), "2026-12-01T12:00:00Z"));
  board.readProofs("2026-12-01T12:00:00Z");
  expect(phaseMerged(board.phase("1"))).toBe(false);
  expect(board.stage("1")).toBe("merged");
  board.continueFrom(sha("c1"), "2026-12-01T12:00:00Z");
  expect(board.stage("1")).toBe("merged");
  expect(phasesToShip(board.plan().phases, board.plan(), board.docs()).map(({ id }) => id)).toEqual(["2"]);
});

test("merges from before this version keep their answer", () => {
  const merged: PrDoc = prDoc({ number: 5, state: "merged", mergedSha: sha("5b") });
  const bare = phaseDoc({ pr: "A", tasks: [task({ done: true, evidence: "shown to Anton" })] });
  expect(phaseShipped(bare, [merged])).toBe(true);
  expect(phaseShipped(bare, [prDoc({ number: 5, state: "green" })])).toBe(false);
});
