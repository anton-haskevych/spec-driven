import { stateDirIn } from "../core/git";
import { reservationDocument } from "../crew/reservations-document";
import { workerAuthority } from "../crew/worker-authority";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { confirmationFile } from "./support/runtime/codex/crew-entry-control";
import { runInstalledCrewWorker, observeInstalledCrewWorker } from "./support/runtime/codex/crew-worker";
import { crewWorkerReader } from "./support/runtime/codex/crew-worker-read";
import { capacityFixture } from "./crew-capacity-fixture";
import { candidate, recordDelegation } from "./crew-delegation-fixture";
import { lease } from "./crew-registry-fixture";
import { offer, unwrap } from "./crew-tick-fixture";
import { installedFixture } from "./installed-worker-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";
import { delegationFixture } from "./worker-delegation-fixture";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

let tree: Tree;
let registry: ReturnType<typeof capacityFixture>;
beforeEach(() => {
  tree = createTree("worker-admission-");
  registry = capacityFixture(tree);
});
afterEach(() => {
  tree.cleanup();
  expect(registry.attempts).toEqual([]);
});

async function registered(root = tree, machine = registry) {
  const f = candidate(root, machine);
  const { common } = machine;
  const run = unwrap(await f.authority.read("registered", lease)).controllers[0]!;
  f.ctx.generation = run.generation;
  f.ctx.refresh = workerAuthority(run, crewWorkerReader(f.controller, "alpha", f.authority, f.world));
  await f.approve();
  expect(f.calls).toBeEmpty();
  const file = stateDirIn(common, "crew", "reservations.json");
  return { ...f, file, registeredRun: run, expectedSession: { source: LOCAL_CODEX, id: f.session.id } };
}

test("the approved private pass verifies support once and delivers the exact reserved execution", async () => {
  const f = await registered();
  const seen = recordDelegation(f);
  const result = await f.pass();
  expect(seen.reads).toBe(1);
  const marker = confirmationFile(f.controller, f.registeredRun);
  const { binding } = JSON.parse(readFileSync(marker + ".qualification", "utf8")).qualification;
  expect(result).toMatchObject({ ok: true, value: { kind: "wait", capacity: "hold" } });
  const [saved] = await f.stored();
  if (saved?.state !== "owned") throw Error("missing owned turn");
  const { reservation } = saved.handle;
  expect(reservation).toMatchObject({ generation: f.registeredRun.generation, target: f.choice.target, slot: 1, source: LOCAL_CODEX });
  expect(saved.handle).toEqual({ reservation, session: f.expectedSession, turn: f.ack.id });
  expect(binding.reservation).toEqual(reservation);
  expect(binding.session).toEqual(f.expectedSession);
  expect(binding.input[1]).toEqual({ type: "skill", name: "spec", path: f.controller.installation.skill });
  expect(binding.input[0].text).toContain("3–5 independent reviewers");
  expect(binding.input[0].text).toContain("execute alpha 1");
  expect(f.calls.filter(c => c.method === "turn/start")).toEqual([
    { method: "turn/start", threadId: f.session.id, input: binding.input },
  ]);
  expect(f.calls.filter(c => c.method === "thread/start")).toHaveLength(1);
  expect(registry.samples.length).toBeGreaterThan(5);
  expect((await f.pass()).ok).toBeFalse();
  expect(seen.reads).toBe(1);
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
  expect(await f.stored()).toEqual([saved]);
});

test.each(["missing", "unsupported"])("%s support holds before creating any root", async mode => {
  const f = await registered();
  if (mode === "unsupported") recordDelegation(f).state = "unsupported";
  expect(await f.pass()).toMatchObject({ ok: false, capacity: "hold",
    reason: expect.stringContaining(mode === "missing" ? "unverified" : "unsupported") });
  expect(f.calls).toBeEmpty();
  expect(f.native.calls).toBeEmpty();
  expect(await f.stored()).toEqual([]);
});

test.each(["caller", "coverage", "session"])("changed %s cannot confirm a delegation result or send a task", async drift => {
  const f = await registered();
  const seen = recordDelegation(f);
  const send = f.ports.codex.request;
  f.ports.codex.request = async (call, ...args) => {
    const reply = await send(call, ...args);
    if (call.method !== "thread/name/set") return reply;
    if (drift === "caller") f.state.active = false;
    else if (drift === "coverage") registry.state.complete = false;
    else {
      const workers = reservationDocument(readFileSync(f.file, "utf8"), registry.common);
      const row = workers?.[0];
      if (row?.state !== "outcome-unknown" || !row.session) throw Error("missing partial root");
      row.session.id = "replacement";
      writeFileSync(f.file, JSON.stringify({ schemaVersion: 1, workers }));
    }
    return reply;
  };
  const result = await f.pass();
  expect(seen.reads).toBe(1);
  if (drift === "caller") expect(f.state.active).toBeFalse();
  if (drift === "coverage") expect(registry.state.complete).toBeFalse();
  expect(result).toMatchObject({ ok: false, capacity: "hold" });
  if (!result.ok) expect(result.reason).not.toContain("delegation");
  expect(reservationDocument(readFileSync(f.file, "utf8"), registry.common)).toMatchObject([
    { state: "outcome-unknown", session: { id: drift === "session" ? "replacement" : f.session.id }, reservation: { slot: 1 } },
  ]);
  expect(f.calls.some(c => c.method === "turn/start")).toBeFalse();
  expect(f.native.calls).toBeEmpty();
});

function occupied(count: number) {
  const helpers = Array.from({ length: 3 }, (_, i) => runtimeSession({ source: LOCAL_CODEX, id: "review-" + i },
    { parent: registry.row.ref, cwd: registry.cwd, status: "busy" }));
  const jobs = Array.from({ length: count }, (_, i) => runtimeSession({ source: LOCAL_CODEX, id: "job-" + i },
    { cwd: registry.other, name: "foreign execute " + (i + 1), status: "busy", ...(i === 1 ? { attention: "input" as const } : {}) }));
  registry.live.snapshot.sessions = [registry.row, ...jobs, ...helpers];
  registry.state.repositories[1]!.jobs = jobs.map(j => j.ref);
  return helpers;
}

test("five executions with a blocked job and three reviewers admit the sixth execution", async () => {
  occupied(5);
  const reservation = { ...offer("foreign").request, source: LOCAL_CODEX, cwd: registry.other, repository: registry.foreign,
    run: "other", slot: 1, generation: "prior", launchKey: "prior-key" };
  tree.write("other/.git/spec-board/crew/reservations.json", JSON.stringify({ schemaVersion: 1, workers: [
    { state: "outcome-unknown", reservation, session: { source: LOCAL_CODEX, id: "job-0" } },
  ] }));
  const f = await registered();
  recordDelegation(f);
  expect(await runInstalledCrewWorker(f.request, installedFixture(f).read)).toMatchObject({ ok: true, value: { kind: "wait" } });
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
});

test("six executions with helpers cannot offer a seventh", async () => {
  occupied(6);
  const f = candidate(tree, registry);
  expect(unwrap(await f.authority.read("six", lease)).legacy).toHaveLength(6);
  expect((await f.pass()).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
});

test("installed confirmations share capability, never authorization or dispatch evidence", async () => {
  const next = createTree("second-assignment-");
  try {
    const machine = capacityFixture(next);
    const first = await registered();
    const second = await registered(next, machine);
    const support = delegationFixture(LOCAL_CODEX);
    const receipts = [];
    for (const f of [first, second]) {
      f.authority.delegation = support;
      const installed = installedFixture(f);
      const result = await runInstalledCrewWorker(f.request, installed.read);
      expect(result).toMatchObject({ ok: true, value: { kind: "wait" } });
      expect(installed.events).toEqual({ opens: 1, closes: 1, unexpected: 0, sends: 1 });
      const file = confirmationFile(f.controller, f.registeredRun);
      const receipt = JSON.parse(readFileSync(file + ".qualification", "utf8")).qualification;
      expect(receipt.schema).toBe(2);
      expect(receipt).not.toHaveProperty("availableReviewers");
      const frame = JSON.parse(JSON.parse(readFileSync(file + ".sent", "utf8")).frame);
      expect(frame.params).toEqual({ threadId: f.session.id, input: receipt.binding.input });
      receipts.push(receipt);
      support.state = "busy";
    }
    expect(support.reads).toBe(1);
    expect(receipts[0].proof).toBe(receipts[1].proof);
    expect(receipts[0].binding.reservation.launchKey).not.toBe(receipts[1].binding.reservation.launchKey);
    expect(receipts[0].binding.input).not.toEqual(receipts[1].binding.input);
    expect(machine.attempts).toBeEmpty();
  } finally { next.cleanup(); }
});

test("a contradiction during the final controller refresh prevents transmission", async () => {
  const f = await registered();
  const capability = recordDelegation(f);
  const installed = installedFixture(f);
  const marker = confirmationFile(f.controller, f.registeredRun);
  const current = installed.controller.current;
  installed.controller.current = async () => {
    if (existsSync(marker + ".qualification")) capability.state = "contradicted";
    return current();
  };
  expect((await runInstalledCrewWorker(f.request, installed.read)).ok).toBeFalse();
  expect(capability.state).toBe("contradicted");
  expect(installed.events.sends).toBe(0);
  expect(existsSync(marker + ".sent")).toBeFalse();
  expect(await f.stored()).toMatchObject([{ state: "outcome-unknown", session: f.expectedSession }]);
});

test("installed runtime drift and missing machine inventory refuse before effects", async () => {
  const f = await registered();
  recordDelegation(f);
  const installed = installedFixture(f);
  installed.runtime.appServerVersion = "changed";
  expect((await runInstalledCrewWorker(f.request, installed.read)).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
  expect((await runInstalledCrewWorker(f.request)).ok).toBeFalse();
  expect((await observeInstalledCrewWorker(f.request)).ok).toBeFalse();
  expect(await f.stored()).toEqual([]);
  expect(installed.events.unexpected).toBe(0);
});

test.each(["execution", "foreign", "continuation", "persisted"])("a %s cannot hide behind a reviewer label", async kind => {
  const [helper] = occupied(5);
  if (!helper) throw Error("missing helper");
  if (kind === "execution") helper.name = "second execute 1";
  if (kind === "foreign") helper.parent = { source: LOCAL_CODEX, id: "unowned" };
  if (kind === "continuation") helper.continuation = registry.row.ref;
  if (kind === "persisted") registry.state.repositories[0]!.jobs.push(helper.ref);
  expect((await registry.read()).ok).toBeFalse();
});

test("owned restart observes worker helpers but never routes an ambiguous approval", async () => {
  const f = await registered();
  recordDelegation(f);
  const first = await runInstalledCrewWorker(f.request, installedFixture(f).read);
  if (!first.ok || first.value.kind !== "wait") throw Error("missing confirmed start");
  const { handle } = first.value.worker;
  const cwd = handle.reservation.cwd;
  const worker = runtimeSession(handle.session, { cwd, status: "busy", attention: "approval" });
  const reviewers = [1, 2, 3].map(i => runtimeSession({ source: LOCAL_CODEX, id: "review-" + i },
    { cwd, status: "busy", parent: worker.ref }));
  registry.live.snapshot.sessions = f.sample.inputs.snapshot.sessions = [registry.row, worker, ...reviewers];
  f.native.state.flags = ["waitingOnApproval"];
  delete f.authority.delegation;
  const next = installedFixture(f);
  const outcome = await observeInstalledCrewWorker(f.request, undefined, next.read);
  expect(outcome).toMatchObject({ value: { kind: "attention", capacity: "hold", reason: "approval" } });
  expect(outcome).not.toHaveProperty("value.route");
  expect(next.events.sends).toBe(0);
  expect(await f.stored()).toEqual([{ state: "owned", handle }]);
});

test("matching auto consent cannot grant unreceipted installed execution", async () => {
  const f = candidate(tree, registry);
  f.request.mode = "auto";
  f.state.request += " auto";
  f.state.answer = "Yes, resume in auto";
  await f.approve();
  recordDelegation(f);
  expect((await runInstalledCrewWorker(f.request, installedFixture(f).read)).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
});
