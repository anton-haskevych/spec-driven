import { afterEach, beforeEach, expect, test } from "bun:test";
import { MACHINE_WORKERS } from "../crew/machine";
import { scheduleWorld } from "./support/runtime/codex/world-schedule";
import { unwrap } from "./crew-tick-fixture";
import { worldFixture } from "./crew-world-schedule-fixture";
import { claimDocument, runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("crew-world-schedule-"); });
afterEach(() => tree.cleanup());

test.each(["execute", "babysit"])("the verified %s offer supplies the exact brief and owned turn", async kind => {
  const f = worldFixture(tree, { sitter: kind === "babysit" });
  const attempts = unwrap(await f.tick());
  const [saved] = await f.stored();
  if (saved?.state !== "owned") throw Error("missing owned worker: " + JSON.stringify(attempts));
  const { reservation } = saved.handle;
  expect(attempts).toEqual([{ state: "owned", reservation }]);
  expect(saved.handle).toEqual({ reservation, session: f.session, turn: f.ack.id });
  const call = f.calls.find(c => c.method === "turn/start")!;
  const text = call.input[0].text;
  expect(call.input[1].path).toBe("/verified/skills/spec/SKILL.md");
  expect(JSON.parse(text.split("\n")[1]!)).toMatchObject({
    request: kind === "execute" ? "execute alpha 1" : "babysit alpha A hold",
    launchKey: reservation.launchKey, cwd: reservation.cwd, revision: reservation.revision, version: "3",
    branch: f.choice.assignment.branch, commit: f.choice.assignment.head,
  });
  expect(text).toContain(kind === "execute" ? "auto (settings pr.ship)" : "hold-for-review");
  expect(unwrap(await f.tick())).toEqual([]);
  expect(f.calls.filter(c => c.method.endsWith("/start"))).toHaveLength(2);
  expect(f.launched).toEqual([]);
});

test("a task approval gate, occupied machine and zero caps prevent reservation", async () => {
  const gate = worldFixture(tree, { gate: true });
  const busy = worldFixture(tree);
  busy.sample.legacy = Array.from({ length: MACHINE_WORKERS }, (_, i) => ({
    repository: "/another", run: "other", machine: "mac", title: "other execute " + (i + 1), state: "working",
  }));
  const worker = worldFixture(tree);
  worker.sample.caps.workers = 0;
  const sitter = worldFixture(tree, { sitter: true });
  sitter.sample.caps.babysitters = 0;
  for (const f of [gate, busy, worker, sitter]) {
    expect(unwrap(await f.tick())).toEqual([]);
    expect(await f.stored()).toEqual([]);
    expect([...f.calls, ...f.launched]).toEqual([]);
  }
});

test("a held execute offer cannot silently lose its hold or strand a slot", async () => {
  const f = worldFixture(tree);
  f.sample.projectShip = "hold-for-review";
  expect(unwrap(await f.tick()).map(a => a.state)).toEqual(["refused"]);
  expect(await f.stored()).toEqual([]);
  expect([...f.calls, ...f.launched]).toEqual([]);
});

test("the worker source routes a Claude choice with its hold intact", async () => {
  const f = worldFixture(tree);
  f.choice.host = "claude";
  f.sample.projectShip = "hold-for-review";
  expect(unwrap(await f.tick()).map(a => a.state)).toEqual(["owned"]);
  expect(f.holds).toEqual([true]);
  expect(f.launched[0]?.source).toEqual(f.sample.current.owner.session.source);
  expect(f.calls).toEqual([]);
});

test("a board request cannot inherit a one-spec registration or switch targets", async () => {
  const f = worldFixture(tree);
  const other = { ...f.choice, target: { ...f.choice.target, spec: "beta" } };
  expect((await scheduleWorld(f.input, [f.choice, other], f.deps)).ok).toBeFalse();
  f.input.expected.spec = null;
  expect((await f.tick()).ok).toBeFalse();
  expect(await f.stored()).toEqual([]);
  expect([...f.calls, ...f.launched]).toEqual([]);
});

test("a Codex controller cannot inherit a legacy actor with the same ID", async () => {
  const f = worldFixture(tree);
  const session = { source: f.deps.codex.source, id: f.sample.current.owner.session.id };
  f.input.expected.owner.session = session;
  f.sample.current.owner.session = session;
  f.sample.caller.session = session;
  f.sample.inputs.snapshot.sessions = [runtimeSession(session, { cwd: f.input.projectDir })];
  expect((await f.tick()).ok).toBeFalse();
  expect(await f.stored()).toEqual([]);
  expect([...f.calls, ...f.launched]).toEqual([]);
  delete f.sample.run.overseer;
  delete f.choice.host;
  expect(unwrap(await f.tick()).map(a => a.state)).toEqual(["owned"]);
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
  expect(f.launched).toEqual([]);
});

type Fixture = ReturnType<typeof worldFixture>;

const changes: Record<string, (f: Fixture) => void> = {
  actor: f => { f.sample.caller.machine = "another"; },
  source: f => { f.deps.codex.source.key = "other"; },
  controller: f => { f.sample.current.generation = "two"; },
  cap: f => { f.sample.caps.workers = 0; },
  gate: f => { f.sample.inputs = worldFixture(tree, { gate: true }).sample.inputs; },
  head: f => {
    const head = "f".repeat(40);
    f.choice.assignment.head = head;
    f.sample.checkouts[0]!.assignment.head = head;
    f.sample.inputs.worktrees = f.sample.inputs.worktrees.map(w => ({ ...w, head }));
  },
  hold: f => { f.sample.projectShip = "hold-for-review"; },
  release: f => { f.sample.installations[1]!.version = "4"; },
  coverage: f => { f.sample.inputs.snapshot.coverage = []; },
  claim: f => { f.sample.inputs.documents = [claimDocument({ ref: f.session, workspace: f.choice.assignment.path })]; },
};

for (const [name, change] of Object.entries(changes)) {
  test.each([1, 2])(`changed ${name} on targeted read %i prevents native launch`, async targeted => {
    const f = worldFixture(tree);
    const { read } = f.deps;
    let requests = 0;
    f.deps.read = async (nonce, verify, request) => {
      if (request && ++requests === targeted) change(f);
      return read(nonce, verify, request);
    };
    const attempts = unwrap(await f.tick());
    expect(requests).toBe(targeted);
    expect(attempts.map(a => a.state)).toEqual([targeted === 1 ? "refused" : "unconfirmed"]);
    expect((await f.stored()).map(w => w.state)).toEqual(targeted === 1 ? [] : ["starting"]);
    expect([...f.calls, ...f.launched]).toEqual([]);
  });
}

test("a new auto setting cannot silently replace an unset ship policy at worker start", async () => {
  const f = worldFixture(tree);
  f.sample.projectShip = null;
  const { read } = f.deps;
  let requests = 0;
  f.deps.read = async (nonce, verify, request) => {
    if (request && ++requests === 2) f.sample.projectShip = "auto";
    return read(nonce, verify, request);
  };
  expect(unwrap(await f.tick()).map(a => a.state)).toEqual(["unconfirmed"]);
  expect([...f.calls, ...f.launched]).toEqual([]);
});

test.each(["label", "policy", "deploy", "review"])("a new PR %s decision before dispatch prevents a turn", async change => {
  const f = worldFixture(tree, { sitter: true });
  const pr = f.sample.checkouts[0]!.pr!;
  const { request } = f.deps.codex;
  f.deps.codex.request = async (call, signal) => {
    const reply = await request(call, signal);
    if (call.method === "thread/name/set") {
      if (change === "label") pr.labels = ["hold-for-review"];
      if (change === "policy") f.sample.projectShip = "auto";
      if (change === "deploy") pr.deployment = "held";
      if (change === "review") pr.review = "review-required";
    }
    return reply;
  };
  expect(unwrap(await f.tick()).map(a => a.state)).toEqual(["unconfirmed"]);
  expect(f.calls.some(c => c.method === "thread/name/set")).toBeTrue();
  expect(f.calls.some(c => c.method === "turn/start")).toBeFalse();
  expect(await f.stored()).toMatchObject([{ state: "outcome-unknown", session: f.session }]);
  expect(f.launched).toEqual([]);
});
