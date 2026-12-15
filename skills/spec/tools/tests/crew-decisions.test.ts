import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, renameSync } from "node:fs";
import { basename, join } from "node:path";
import { runReceipt } from "./support/crew/decision-notice";
import { machineIndex } from "../crew/machine-index";
import { participants } from "../crew/machine-participants";
import { enrolled } from "./machine-fixture";
import { decisionFixture, path } from "./crew-decision-fixture";
import { unwrap } from "./crew-tick-fixture";
import { createTree, type Tree } from "./tree";
import { seedRecord } from "./fake-record";

let tree: Tree;
beforeEach(() => { tree = createTree("decisions-"); });
afterEach(() => tree.cleanup());

test("confirmed controller resolves routine work immediately with overseer attribution and keeps the slot", async () => {
  const f = await decisionFixture(tree);
  await f.ask();
  expect(f.doc()).not.toHaveProperty("answer");
  const result = unwrap(await f.run());
  expect(result.kind).toBe("scheduled");
  expect(f.doc()).toMatchObject({ answer: { text: "Nearest", by: "overseer", actor: { ref: f.input.expected.owner.session } } });
  expect(result).toMatchObject({ decisions: [{ kind: "decided" }] });
  expect(f.notices).toBeEmpty();
  expect(await f.stored()).toEqual([f.worker]);
  expect((await f.run()).ok).toBeFalse();
});

test("council advice needs an independent panel and no delay", async () => {
  const f = await decisionFixture(tree);
  const grant = { kind: "council" as const, binding: f.binding, revision: "r1", answer: "Up", reviewers: ["a", "b", "b"] };
  f.state.grant = grant;
  unwrap(await f.tick());
  expect(f.doc()).not.toHaveProperty("answer");
  f.state.grant = { ...grant, reviewers: ["a", "b", "c"] };
  unwrap(await f.tick());
  expect(f.doc()).toMatchObject({ answer: { by: "overseer", text: "Up" } });
  expect(f.notices).toBeEmpty();
});

test("only confirmed delivery starts one window, a restart at 179 seconds keeps the original deadline", async () => {
  const f = await decisionFixture(tree);
  f.delegate();
  f.decisions.notify = async notice => {
    f.notices.push(notice);
    f.state.now += 5000;
    return { id: notice.id, at: f.state.now };
  };
  unwrap(await f.tick());
  expect(f.notices).toHaveLength(1);
  expect(f.notices[0]).toMatchObject({ recommendation: "Nearest", windowMs: 180000, phase: "1", spec: "alpha" });
  f.state.now += 179000;
  expect(await f.tick()).toMatchObject({ decisions: [{ kind: "waiting", deadline: 1185000 }] });
  expect(f.doc()).not.toHaveProperty("answer");
  f.state.now += 1000;
  await Promise.all([f.tick(), f.tick()]);
  unwrap(await f.tick());
  expect(f.doc()).toMatchObject({ answer: { by: "overseer", text: "Nearest" } });
  expect(f.record.commits.size).toBe(2);
  expect(f.notices).toHaveLength(1);
});

test("a registered human answer overrides the recommendation and is never repeated", async () => {
  const f = await decisionFixture(tree);
  f.delegate();
  unwrap(await f.tick());
  f.state.now += 179000;
  expect((await f.reply("Down")).kind).toBe("landed");
  f.state.now += 1000;
  unwrap(await f.tick());
  expect(f.doc()).toMatchObject({ answer: { by: "anton", text: "Down" } });
  expect(f.record.commits.size).toBe(2);
});

test.each(["gate", "human", "missing", "changed", "revoked", "clock", "ambiguous"])("%s never expires", async scenario => {
  const f = await decisionFixture(tree, scenario === "gate");
  f.delegate();
  if (scenario === "human") f.state.grant = { kind: "human", binding: f.binding };
  if (scenario === "missing") f.state.grant = undefined;
  if (scenario === "ambiguous") f.decisions.notify = async notice => { f.notices.push(notice); throw Error("lost ack"); };
  unwrap(await f.tick());
  const original = f.state.grant;
  if (scenario === "changed") seedRecord(f.record, { [path]: { ...f.question, recommend: "Up" } });
  if (scenario === "revoked") f.state.grant = undefined;
  if (scenario === "clock") f.state.now--;
  unwrap(await f.tick());
  f.state.grant = original;
  f.state.now += 86400000;
  unwrap(await f.tick());
  expect(f.doc()).not.toHaveProperty("answer");
  expect(f.notices).toHaveLength(1);
  expect(await f.stored()).toEqual([f.worker]);
});

test("a human reply reaching the board at the conditional push wins", async () => {
  const f = await decisionFixture(tree);
  f.delegate();
  unwrap(await f.tick());
  f.state.now += 180000;
  f.record.racerBeforeNextPush = () => {
    seedRecord(f.record, { [path]: { ...f.question, answer: { by: "anton", text: "Down", at: new Date(f.state.now).toISOString() } } });
  };
  unwrap(await f.tick());
  expect(f.doc()).toMatchObject({ answer: { by: "anton", text: "Down" } });
  expect(f.notices).toHaveLength(1);
});

test("a withdrawal during commit prevents the prepared answer reaching the board", async () => {
  const f = await decisionFixture(tree);
  f.delegate();
  unwrap(await f.tick());
  const commit = f.record.commit;
  f.record.commit = (...args) => { f.state.grant = undefined; return commit(...args); };
  f.state.now += 180000;
  unwrap(await f.tick());
  expect(f.state.grant).toBeUndefined();
  expect(f.doc()).not.toHaveProperty("answer");
});

test("readback of a lost receipt recovers only the original notification without retrying delivery", async () => {
  const f = await decisionFixture(tree);
  f.delegate();
  f.decisions.notify = async notice => { f.notices.push(notice); return undefined; };
  unwrap(await f.tick());
  const id = f.notices[0]!.id;
  f.state.receipt = { id: id + "x", at: f.state.now };
  f.state.now += 181000;
  unwrap(await f.tick());
  expect(f.doc()).not.toHaveProperty("answer");
  f.state.receipt = { id, at: 1000000 };
  unwrap(await f.tick());
  unwrap(await f.tick());
  expect(f.doc()).toMatchObject({ answer: { by: "overseer" } });
  expect(f.notices).toHaveLength(1);
});

test.each(["answer", "revision", "binding", "authority", "invalid time"])("the original deadline cannot follow changed %s", async change => {
  const f = await decisionFixture(tree);
  f.delegate();
  unwrap(await f.tick());
  const grant = f.state.grant;
  if (grant?.kind !== "delegated") throw Error("missing grant");
  f.state.now += 180000;
  if (change === "answer") grant.answer = "Different";
  if (change === "revision") grant.revision = "r2";
  if (change === "binding") grant.binding = "other worker";
  if (change === "authority") f.decisions.writerCurrent = () => false;
  if (change === "invalid time") f.state.now = NaN;
  unwrap(await f.tick());
  expect(f.doc()).not.toHaveProperty("answer");
  expect(f.notices).toHaveLength(1);
});

test("a competing tick sees a pending notice while the original delivery is outside the lease", async () => {
  const f = await decisionFixture(tree);
  f.delegate();
  const started = Promise.withResolvers<void>();
  const done = Promise.withResolvers<void>();
  f.decisions.notify = async notice => {
    f.notices.push(notice);
    started.resolve();
    await done.promise;
    return { id: notice.id, at: f.state.now };
  };
  const first = f.tick();
  await started.promise;
  f.state.now += 181000;
  try {
    expect(await f.tick()).toMatchObject({ ok: true, decisions: [{ kind: "reconcile" }] });
    expect(f.doc()).not.toHaveProperty("answer");
  } finally { done.resolve(); }
  expect(await first).toMatchObject({ decisions: [{ kind: "waiting", deadline: 1361000 }] });
  expect(f.notices).toHaveLength(1);
});

test("a confirmed intervention survives a new participant and five foreign workers without releasing its slot", async () => {
  const f = await decisionFixture(tree);
  const { sharedMachineDir, expected } = f.input;
  const index = machineIndex(sharedMachineDir)!;
  const scope = { machine: index.machine, epoch: index.epoch, configured: [expected.owner.session.source],
    repositories: [expected.repository] };
  expected.capacityScope = f.sample.current.capacityScope = f.controllers[0]!.capacityScope = scope;
  f.delegate();
  await f.ask();

  const repository = join(sharedMachineDir, "other", ".git");
  mkdirSync(repository, { recursive: true });
  const expanded = enrolled(sharedMachineDir, [repository], [...index.configured]);
  const foreign = Array.from({ length: 5 }, (_, i) => ({
    ...f.handle.reservation, repository, run: "beta", launchKey: "other-" + i, slot: i + 1, cwd: "/other/" + i,
    target: { kind: "execute" as const, spec: "beta", id: String(i + 1) },
  }));
  tree.write("other/.git/spec-board/crew/reservations.json", JSON.stringify({
    schemaVersion: 1, workers: foreign.map(reservation => ({ state: "outcome-unknown", reservation })),
  }));
  f.sample.otherRepositoryReservations = foreign;
  expect(unwrap(await f.run())).toMatchObject({ kind: "scheduled", attempts: [], decisions: [{ kind: "waiting" }] });
  const census = participants(expanded);
  expect(census?.workers.get(expected.repository)).toEqual([f.worker]);
  expect(census?.workers.get(repository)).toHaveLength(5);
  f.state.now += 180000;
  expect(await f.tick()).toMatchObject({ decisions: [{ kind: "decided" }], value: [] });
  expect(f.doc()).toMatchObject({ answer: { by: "overseer", text: "Nearest" } });
  expect(f.notices).toHaveLength(1);
  expect(participants(expanded)?.workers.get(expected.repository)).toEqual([f.worker]);
});

test("a receipt in the earlier private location holds the decision instead of sending again", async () => {
  const f = await decisionFixture(tree);
  f.delegate();
  unwrap(await f.tick());
  const receipt = runReceipt(f.handle, "q1");
  renameSync(receipt, join(f.input.expected.repository, "spec-board", "crew", basename(receipt).slice("crew-".length)));
  f.state.now += 180000;
  expect(await f.tick()).toMatchObject({ decisions: [{ kind: "reconcile" }] });
  expect(f.notices).toHaveLength(1);
  expect(f.doc()).not.toHaveProperty("answer");
});
