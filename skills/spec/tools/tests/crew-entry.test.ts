import { afterEach, beforeEach, expect, test } from "bun:test";
import { reserveWorker } from "../crew/reservations";
import { offer, unwrap } from "./crew-tick-fixture";
import { crewFixture } from "./crew-entry-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("crew-entry-"); });
afterEach(() => tree.cleanup());

test.each(["hold", "auto"])("a Codex controller resumes one approved %s PR at the exact head", async mode => {
  const f = crewFixture(tree, { sitter: true });
  f.sample.projectShip = "auto";
  if (mode === "auto") {
    f.request.mode = "auto";
    f.state.request += " auto";
  }
  f.sample.state = f.sample.run.state = "paused";
  const proposed = await f.ask();
  expect(proposed.question).toContain(f.choice.assignment.head);
  expect(proposed.question).toContain('"number":13');
  expect(f.state.transitions).toBe(0);
  expect(f.calls).toBeEmpty();
  if (mode === "auto") {
    expect((await f.run()).ok).toBeFalse();
    expect(f.state.transitions).toBe(0);
    f.state.answer = "Yes, resume in auto";
  }
  const confirmed = unwrap(await f.run());
  expect(confirmed.kind).toBe("scheduled");
  expect(confirmed.remaining).toEqual(await f.stored());
  expect(f.state.transitions).toBe(1);
  const task = f.calls.find(c => c.method === "turn/start");
  expect(task?.input[0].text).toContain(mode === "hold" ? "babysit alpha A hold" : '"request":"babysit alpha A"');
  expect((await f.run()).ok).toBeFalse();
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
});

test("existing hold policy is preserved even when the controller requests auto", async () => {
  const f = crewFixture(tree, { sitter: true });
  f.request.mode = "auto";
  f.state.request += " auto";
  const proposal = await f.ask();
  expect(proposal.question).toContain('"hold":true');
  f.state.answer = "Yes, resume in auto";
  expect((await f.run()).ok).toBeTrue();
  expect(f.calls.find(c => c.method === "turn/start")?.input[0].text).toContain("babysit alpha A hold");
});

test("a gate, unsupported run state or legacy controller ID cannot grant a resume", async () => {
  for (const name of ["gate", "legacy", "stood-down", "finished", "duplicate", "missing"]) {
    const f = crewFixture(tree, { gate: name === "gate" });
    if (name === "legacy") f.sample.run.overseer = f.controller.owner.session.id;
    if (name === "stood-down" || name === "finished") f.sample.run.state = f.sample.state = name;
    if (name === "duplicate") f.state.controllers.push(f.sample.current);
    if (name === "missing") f.state.controllers = [];
    expect((await f.run()).ok, name).toBeFalse();
    expect(f.calls).toBeEmpty();
    expect(await f.stored()).toBeEmpty();
  }
});

test("existing worker evidence survives the guarded resume and still counts against capacity", async () => {
  const f = crewFixture(tree);
  const previous = unwrap(await reserveWorker(f.ctx, offer("alpha", "B", "babysit").request));
  f.sample.state = f.sample.run.state = "paused";
  const approved = await f.ask();
  expect(approved.remaining).toEqual([previous]);
  const confirmed = unwrap(await f.run());
  expect(confirmed.remaining).toHaveLength(2);
  expect(confirmed.remaining[0]).toEqual(previous);
  expect(confirmed.remaining).toEqual(await f.stored());
});

type Fixture = ReturnType<typeof crewFixture>;
const changes: Record<string, (f: Fixture) => void> = {
  question: f => { f.state.question += " extra"; },
  skill: f => { f.controller.executionPath = "/verified/skills/spec-execute/SKILL.md"; },
  request: f => { f.state.request += " auto"; },
  authority: f => { f.request.mode = "auto"; },
  origin: f => { f.choice.assignment.base = { ...f.choice.assignment.base, url: "/changed" }; },
  answer: f => { f.state.answer = "Yes"; },
  inactive: f => { f.state.active = false; },
  user: f => { f.sample.caller.user = "someone else"; },
  generation: f => { f.sample.current.generation = "replacement"; },
  version: f => { f.state.version = "later"; },
  controller: f => { f.state.controllers.push(f.sample.current); },
  head: f => { f.sample.checkouts[0]!.pr!.headRefOid = "a".repeat(40); },
  review: f => { f.sample.checkouts[0]!.pr!.review = "approved"; },
  "deployment gate": f => { f.sample.checkouts[0]!.deployGate = "infra"; },
  deployment: f => { f.sample.checkouts[0]!.pr!.deployment = "held"; },
  label: f => { f.sample.checkouts[0]!.pr!.labels = ["hold-for-review"]; },
  policy: f => { f.sample.projectShip = "auto"; },
  cap: f => { f.sample.caps.babysitters = 0; },
  spec: f => { f.choice.target.spec = "beta"; },
  package: f => { f.sample.installations[1]!.version = "older"; },
};
for (const [name, change] of Object.entries(changes)) {
  test("a changed " + name + " after the question preserves the paused run", async () => {
    const f = crewFixture(tree, { sitter: true });
    f.sample.state = f.sample.run.state = "paused";
    await f.ask();
    change(f);
    expect((await f.run()).ok).toBeFalse();
    expect(f.state.transitions).toBe(0);
    expect(await f.stored()).toBeEmpty();
    expect(f.calls).toBeEmpty();
  });
}

test("a lost resume receipt or switched head after compare-and-swap cannot dispatch", async () => {
  for (const lost of [false, true]) {
    const f = crewFixture(tree, { sitter: true });
    f.sample.state = f.sample.run.state = "paused";
    f.controller.binding = "request-" + lost;
    const resume = f.ports.resumePaused;
    f.ports.resumePaused = async (...args) => {
      const next = await resume(...args);
      if (lost) throw Error("lost state transition");
      f.sample.checkouts[0]!.pr!.headRefOid = "f".repeat(40);
      return next;
    };
    await f.ask();
    expect((await f.run()).ok).toBeFalse();
    expect(f.state.transitions).toBe(1);
    expect(f.calls).toEqual([]);
    expect(await f.stored()).toBeEmpty();
  }
});

test("a review hold arriving after thread creation leaves the partial worker visible without sending a turn", async () => {
  const f = crewFixture(tree, { sitter: true });
  const request = f.ports.codex.request;
  f.ports.codex.request = async (call, signal) => {
    const result = await request(call, signal);
    if (call.method === "thread/name/set") f.sample.checkouts[0]!.pr!.labels = ["hold-for-review"];
    return result;
  };
  await f.ask();
  const outcome = unwrap(await f.run());
  expect(outcome.kind).toBe("reconcile");
  expect(outcome.remaining).toEqual(await f.stored());
  expect(outcome.remaining[0]).toMatchObject({ state: "outcome-unknown", session: { id: "fresh" } });
  expect(f.calls.some(c => c.method === "turn/start")).toBeFalse();
});

test("a previously accepted reply cannot run twice even when no work was dispatched", async () => {
  const f = crewFixture(tree);
  f.controller.executionPath = "/verified/skills/spec-oversee-crew/SKILL.md";
  f.state.request = "alpha";
  f.request.choices = [];
  await f.ask();
  expect(unwrap(await f.run())).toMatchObject({ kind: "scheduled", attempts: [], remaining: [] });
  expect((await f.run()).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
});

test("auto approval on a reviewed hold applies to that precise commit only", async () => {
  const f = crewFixture(tree, { sitter: true });
  f.request.mode = "auto";
  f.state.request += " auto";
  f.state.answer = "Yes, resume in auto";
  const pr = f.sample.checkouts[0]!.pr!;
  pr.review = "approved";
  pr.reviewedHead = f.choice.assignment.head;
  f.sample.inputs.prs = { ok: true, value: (f.sample.inputs.prs !== "local" && f.sample.inputs.prs.ok
    ? f.sample.inputs.prs.value : []).map(row => ({ ...row, review: "approved" })) };
  expect((await f.ask()).question).toContain('"hold":false');
  pr.reviewedHead = "a".repeat(40);
  expect((await f.run()).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
});
