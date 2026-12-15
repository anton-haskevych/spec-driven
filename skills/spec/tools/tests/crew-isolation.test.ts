import { afterEach, beforeEach, expect, test } from "bun:test";
import { joinedActivity } from "../board/joined-activity";
import { notOpenedPrDoc } from "../plan/docs/pr-doc";
import { workspaceView } from "./board-factories";
import { pinnedPlan, type ManagedPlanRequest } from "../commands/managed-plan-edit";
import { controlReservedWorker } from "./support/crew/worker-control";
import type { OwnedWorker } from "../crew/worker-ownership";
import { prDocPath, phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { tickPlan } from "../plan/ops/tick";
import { specLayout } from "../pr/groups";
import { writeRecord } from "../record/write";
import { scheduleWorld } from "./support/runtime/codex/world-schedule";
import { decisionFixture, path } from "./crew-decision-fixture";
import { observer } from "./crew-observer-fixture";
import { fixture, lanes, unwrap } from "./crew-tick-fixture";
import { docOf, seedRecord } from "./fake-record";
import { phaseDoc, questionDoc, task } from "./record-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("isolation-"); });
afterEach(() => tree.cleanup());

test("a stale ready row cannot launch a parked phase or its consumers, the sibling lane stays usable", async () => {
  const world = lanes();
  world.questions = [{ ...questionDoc({ about: "alpha#1a" }), spec: "alpha", version: "q" }];
  const f = fixture(tree, world);
  await f.tick();
  expect(f.launched.map(r => r.target.id)).toEqual(["2", "3"]);
});

test("a stale dependency snapshot fails closed even when the task marks still match", async () => {
  const f = await decisionFixture(tree);
  const read = f.ports.read;
  f.ports.read = async (...args) => {
    const result = await read(...args);
    f.sample.inputs.states.get("alpha")!.phases[0]!.edges.needs = ["missing"];
    return result;
  };
  expect((await f.tick()).ok).toBeFalse();
  expect(f.doc()).not.toHaveProperty("answer");
});

test("live native input needs one session notice and cannot carry an unrelated board decision", async () => {
  const f = await decisionFixture(tree);
  f.ports.observers = [observer(f.handle, { attention: "approval" }).port];
  unwrap(await f.tick());
  f.state.now += 86400000;
  unwrap(await f.tick());
  expect(f.notices).toEqual([expect.objectContaining({ session: f.handle.session })]);
  expect(f.notices[0]).not.toHaveProperty("windowMs");
  expect(f.doc()).not.toHaveProperty("answer");
  expect(await f.stored()).toEqual([f.worker]);
});

type Fixture = Awaited<ReturnType<typeof decisionFixture>>;
const spec = "alpha";
const validate = validateRecordDoc;

async function close(f: Fixture, worker: OwnedWorker) {
  const { handle } = worker;
  const { port } = observer(handle, {
    activity: "completed", children: { foreground: "clear", yielded: "clear", descendants: "clear" },
    completion: { handle, text: "Crew: needs you 0 · next nothing", facts: {
      kind: "execute", tree: handle.reservation.cwd, dirty: false, pushed: true, handedOff: true, claimLive: false,
    } },
  });
  const result = await controlReservedWorker({ ...f.ctx, controlCurrent: () => true }, worker, {
    ...port, control: async request => ({ ok: true, value: { ...request, outcome: "acknowledged" } }),
  }, "archive");
  expect(unwrap(result).capacity).toBe("release");
  f.ports.observers = [];
  f.sample.inputs.snapshot.sessions = f.sample.inputs.snapshot.sessions.filter(s => s.ref.id !== handle.session.id);
}

async function split(f: Fixture, open: number[]) {
  const { owner } = f.input.expected;
  const request: ManagedPlanRequest = { action: "plan", expectedTip: f.record.tip!, command: "split",
    intent: { spec, id: "1", titles: ["Build dry run"], items: [open] } };
  const plan = pinnedPlan(request, { ref: owner.session, host: owner.machine, who: owner.user, tree: "main" },
    f.sample.now, () => undefined);
  return writeRecord(f.record, plan, { validate });
}

function partial(f: Fixture) {
  const plan = f.sample.inputs.plans.joined(spec)!;
  seedRecord(f.record, {
    [specDocPath(spec)]: { ...plan.spec, phases: ["1", "2", "3"] },
    [phaseDocPath(spec, "1")]: phaseDoc({ pr: "A", tasks: [
      task({ id: "1.0", done: true, evidence: "accepted" }), task({ text: "Decide rounding" }),
      task({ id: "1.2", text: "Build dry run" }),
    ] }),
    [phaseDocPath(spec, "2")]: phaseDoc({ id: "2", pr: "A", needs: ["1"] }),
    [phaseDocPath(spec, "3")]: phaseDoc({ id: "3", pr: "A", needs: ["2"] }),
  });
  f.refresh();
}

function schedule(f: Fixture) {
  f.refresh();
  const state = f.sample.inputs.states.get(spec)!;
  f.sample.checkouts[0]!.checkout = specLayout(state);
  const choices = state.phases.map(({ id }) => ({ ...f.choice, host: "claude",
    target: { spec, id, kind: "execute" as const } }));
  return scheduleWorld(f.input, choices, f.ports);
}

test("a split cannot empty the parked phase and incorrectly unlock its consumers", async () => {
  const f = await decisionFixture(tree);
  await close(f, f.worker);
  partial(f);
  expect(await split(f, [1, 2])).toMatchObject({ kind: "refused" });
});

test("verified close-out frees the lane for the independent part and the answer resumes the original once", async () => {
  const f = await decisionFixture(tree);
  f.state.grant = { kind: "human", binding: f.binding };
  unwrap(await f.tick());
  expect(await f.stored()).toEqual([f.worker]);
  await close(f, f.worker);
  partial(f);
  expect(await split(f, [2])).toMatchObject({ kind: "landed" });
  expect(unwrap(await schedule(f))).toMatchObject([{ state: "owned", reservation: { target: { id: "1a" } } }]);
  const [worker] = await f.stored();
  if (worker?.state !== "owned") throw Error("independent phase not started");
  const taskPlan = tickPlan({ spec, phase: "1a", task: "1.2", at: f.sample.now.toISOString(),
    tree: "dry-run", evidence: "dry run complete", session: worker.handle.session.id });
  expect(await writeRecord(f.record, taskPlan, { validate })).toMatchObject({ kind: "landed" });
  expect(docOf(f.record, phaseDocPath(spec, "1a"))).toMatchObject({ tasks: [{ done: true, evidence: "dry run complete" }] });
  expect(docOf(f.record, path)).not.toHaveProperty("answer");
  await close(f, worker);
  expect(unwrap(await schedule(f))).toEqual([]);
  expect((await f.reply("Down")).kind).toBe("landed");
  await Promise.all([schedule(f), schedule(f)]);
  expect(unwrap(await schedule(f))).toEqual([]);
  expect(f.launched.map(r => r.target.id)).toEqual(["1a", "1"]);
  expect(docOf(f.record, phaseDocPath(spec, "1"))).toMatchObject({ tasks: [
    { done: true, evidence: "accepted" }, { done: false, id: "1.1" },
  ] });
  expect(docOf(f.record, phaseDocPath(spec, "2"))).toMatchObject({ needs: ["1"] });
  expect(docOf(f.record, phaseDocPath(spec, "3"))).toMatchObject({ needs: ["2"] });
});

test("a second lane starts on the first pass even when native approval never arrives", async () => {
  const f = await decisionFixture(tree);
  const { sample, choice } = f;
  const { inputs } = sample;
  const branch = { cutFrom: choice.assignment.base.head, shipAlone: ["B"] };
  const plan = inputs.plans.joined(spec)!;
  const doc = notOpenedPrDoc(spec, "B");
  const final = notOpenedPrDoc(spec, "default");
  seedRecord(f.record, {
    [specDocPath(spec)]: { ...plan.spec, phases: ["1", "2"], specBranch: branch },
    [phaseDocPath(spec, "2")]: phaseDoc({ id: "2", pr: "B" }),
    [prDocPath(spec, "B")]: doc, [prDocPath(spec, "default")]: final,
  });
  inputs.nodes.get(spec)!.specBranch = branch;
  f.refresh();
  const checkout = specLayout(inputs.states.get(spec)!, branch);
  const assignment = { ...choice.assignment, path: "/work/B", branch: doc.branch };
  const { head, path } = assignment;
  inputs.worktrees = [...inputs.worktrees, { path, branch: doc.branch, head,
    locked: false, detached: false, prunable: false, isMain: false }];
  inputs.workspaces = [...inputs.workspaces, workspaceView(path, [], { branch: doc.branch })];
  inputs.worktreePaths = [...inputs.worktreePaths, path];
  inputs.prDocs = new Map([[spec, inputs.plans.prs(spec)!]]);
  inputs.joinedActivity = joinedActivity([inputs.plans.joined(spec)!], inputs.worktrees, inputs.plans.prs);
  sample.checkouts = [{ ...sample.checkouts[0]!, checkout }, { assignment, checkout, clean: true }];
  sample.run.caps.workers = 2;
  f.ports.observers = [observer(f.handle, { attention: "approval" }).port];
  const choices = [choice, { ...choice, host: "claude", assignment, target: { ...choice.target, id: "2" } }];
  const run = () => scheduleWorld(f.input, choices, f.ports);
  expect(unwrap(await run())).toMatchObject([{ state: "owned", reservation: { slot: 2, target: { id: "2" } } }]);
  expect(unwrap(await run())).toEqual([]);
  expect(f.notices).toHaveLength(1);
  expect(await f.stored()).toContainEqual(f.worker);
  expect(f.doc()).not.toHaveProperty("answer");
});
