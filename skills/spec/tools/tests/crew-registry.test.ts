import { afterEach, beforeEach, expect, test } from "bun:test";
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { workerAuthority } from "../crew/worker-authority";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { registryReader } from "./support/runtime/codex/crew-registry-read";
import { installedCrewRegistry } from "./support/runtime/codex/crew-registry";
import { crewWorkerReader } from "./support/runtime/codex/crew-worker-read";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { capacityFixture, exclusive, pairedRegistry, registryGit } from "./crew-capacity-fixture";
import { lease } from "./crew-registry-fixture";
import { offer, unwrap } from "./crew-tick-fixture";
import { runText, workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("crew-registry-"); });
let attempts: string[];
afterEach(() => {
  tree.cleanup();
  expect(attempts).toEqual([]);
});

function fixture() {
  const f = capacityFixture(tree);
  attempts = f.attempts;
  return f;
}

test("verified absence admits a fresh controller without probing, omitted participation holds", async () => {
  const f = fixture();
  const read = exclusive(f);
  const result = await read("exclusive", lease);
  expect(f.attempts).toEqual([]);
  expect(result).toMatchObject({ ok: true, value: { sample: "exclusive", coverage: "complete" } });
  expect((await f.omitted("missing", lease)).ok).toBeFalse();
  expect(f.attempts).toEqual([]);
});

test("a caller cannot substitute self authority for a missing published registration", async () => {
  const f = fixture();
  const pass = workerPassFixture(tree);
  pass.controller.cwd = pass.sample.inputs.currentPath = pass.sample.inputs.snapshot.sessions[0]!.cwd = f.cwd;
  pass.controller.common = f.common;
  const read = crewWorkerReader(pass.controller, "alpha", { ...pass.authority, read: f.reader }, pass.world);
  expect((await read("valid", lease)).ok).toBeTrue();
  delete f.documents[sessionDocPath(f.native.own)];
  expect((await read("nonce", lease)).ok).toBeFalse();
  expect((await f.read()).ok).toBeFalse();
  expect(pass.calls).toBeEmpty();
  expect((await installedCrewRegistry({ action: "resume", spec: "alpha", mode: "auto" })).ok).toBeFalse();
  expect((await installedCrewRegistry({ action: "resume", spec: "alpha", mode: "hold" })).ok).toBeFalse();
});

test("the exact current controller and immutable generation survive a fresh sample", async () => {
  const f = fixture();
  const result = unwrap(await f.read());
  expect(result).toMatchObject({ sample: "fresh", coverage: "complete", legacy: [], held: [], otherRepositoryReservations: [],
    version: Bun.CryptoHasher.hash("sha256", runText, "hex"), controllers: [{ repository: f.common, spec: "alpha", run: "alpha",
      runner: "anton", owner: { session: f.native.own, user: "anton", machine: "mac" } }] });
  expect(unwrap(await f.reader("later", lease))).toEqual({ ...result, sample: "later" });
  tree.write(f.run, runText + "changed");
  expect((await f.read()).ok).toBeFalse();
});

test("registration is scoped to the host, user, source, plan, tree, branch and active run", async () => {
  const f = fixture();
  const path = sessionDocPath(f.native.own);
  for (const delta of [
    { host: "remote" }, { who: "other" }, { spec: "beta" }, { mode: "execute" }, { branch: "topic" }, { tree: "worker" },
    { planVersion: 2 }, { planVersion: undefined }, { lastWriteAt: "2020-01-01T00:00:00Z" },
    { lastWriteAt: "2099-01-01T00:00:00Z" }, { schemaVersion: 7 }, { ref: legacyClaudeRef("controller") },
    { ref: { source: { runtime: "codex", key: "other" }, id: "controller" } },
  ]) {
    f.documents[path] = { ...f.doc, ...delta };
    expect((await f.read()).ok).toBeFalse();
  }
  f.documents[path] = f.doc;
  expect((await f.read()).ok).toBeTrue();
  tree.write("main/.git/spec-board/crew/run.md", runText);
  expect((await f.read()).ok).toBeFalse();
});

test("unreadable, duplicate, board-wide or competing registrations cannot disappear in a display projection", async () => {
  const f = fixture();
  const ref = legacyClaudeRef("controller");
  for (const doc of [null, f.doc, { ...f.doc, ref, spec: undefined }, { ...f.doc, ref, host: "remote" },
    { ...f.doc, ref, host: "remote", mode: "execute" }, { ...f.doc, ref, mode: "babysit" }]) {
    f.documents[sessionDocPath(ref)] = doc;
    expect((await f.read()).ok).toBeFalse();
  }
});

test("fresh native selection, complete coverage, unique busy root and intact lease are required on every read", async () => {
  const f = fixture();
  const { snapshot } = f.live;
  expect((await f.read()).ok).toBeTrue();
  for (const delta of [{ parent: f.native.own }, { continuation: f.native.own }, { attention: "approval" as const },
    { status: "idle" as const }, { cwd: f.worker }, { ref: legacyClaudeRef("controller") }]) {
    snapshot.sessions = [{ ...f.row, ...delta }];
    expect((await f.read()).ok).toBeFalse();
  }
  for (const row of [f.row, runtimeSession(legacyClaudeRef("controller"), { cwd: f.cwd })]) {
    snapshot.sessions = [f.row, row];
    expect((await f.read()).ok).toBeFalse();
  }
  snapshot.sessions = [f.row];
  const coverage = snapshot.coverage;
  snapshot.coverage = coverage.slice(0, 1);
  expect((await f.read()).ok).toBeFalse();
  snapshot.coverage = coverage;
  let checks = 0;
  expect((await f.reader("lost", () => ++checks > 2 ? { ok: false, reason: "lost" } : lease())).ok).toBeFalse();
  f.state.current = false;
  expect((await f.read()).ok).toBeFalse();
});

test("blocked Claude work and foreign unknown Codex reservations count once, including across linked jobs", async () => {
  const f = fixture();
  const agent = { kind: "background", sessionId: "blocked", id: "job", name: "beta execute 1", cwd: f.other, state: "blocked" };
  f.state.roster = JSON.stringify([agent, { ...agent, sessionId: "old", id: "old", state: "done" }]);
  const ref = { source: LOCAL_CODEX, id: "busy" };
  f.live.snapshot.sessions = [f.row, runtimeSession(ref, { cwd: f.other, name: "gamma execute 1" }),
    runtimeSession(legacyClaudeRef("blocked"), { cwd: f.other, name: agent.name })];
  const reservation = { ...offer("gamma").request, repository: f.foreign, cwd: f.other, slot: 1, source: LOCAL_CODEX,
    launchKey: "held", run: "gamma", generation: "old" };
  const path = "other/.git/spec-board/crew/reservations.json";
  tree.write(path, JSON.stringify({ schemaVersion: 1, workers: [{ state: "outcome-unknown", reservation, session: ref }] }));
  const result = unwrap(await f.read());
  expect(result.legacy).toHaveLength(1);
  expect(result.otherRepositoryReservations).toEqual([reservation]);
  const current = result.controllers[0]!;
  const refresh = workerAuthority(current, async (sample, verify) => {
    const next = await f.reader(sample, verify);
    if (!next.ok) return next;
    return { ok: true, value: { ...next.value, current: next.value.controllers[0]!,
      caller: current.owner, state: "running", caps: { workers: 1, babysitters: 1 } } };
  });
  expect(unwrap(await refresh(lease)).otherMachineWorkers).toBe(2);
  tree.write(path, "{}");
  expect((await f.read()).ok).toBeFalse();
});

test("partial agent output, pending writes and competing checkout aliases hold", async () => {
  const f = fixture();
  const agent = { kind: "background", id: "x", sessionId: "s", cwd: f.other, name: "beta execute 1", state: "working" };
  for (const raw of ["bad", "[{}]", JSON.stringify([agent, agent]), JSON.stringify([{ ...agent, state: "napping" }])]) {
    f.state.roster = raw;
    expect((await f.read()).ok).toBeFalse();
  }
  symlinkSync(f.worker, join(f.other, "alias"));
  f.state.roster = JSON.stringify([{ ...agent, cwd: join(f.other, "alias") }]);
  expect((await f.read()).ok).toBeFalse();
  f.state.roster = "[]";
  expect((await f.read()).ok).toBeTrue();
  tree.write("main/.git/spec-board/outbox/1.json", "{}");
  expect((await f.read()).ok).toBeFalse();
});

test("only the exact reserved worker can share the project and it never consumes a second slot", async () => {
  const f = fixture();
  const { generation } = unwrap(await f.read()).controllers[0]!;
  const reservation = { ...offer("alpha").request, repository: f.common, cwd: f.worker, slot: 1, source: LOCAL_CODEX,
    launchKey: "one", run: "alpha", generation };
  const path = "main/.git/spec-board/crew/reservations.json";
  const ref = { source: LOCAL_CODEX, id: "worker" };
  const live = runtimeSession(ref, { cwd: f.worker, name: "alpha execute 1", status: "busy" });
  const owned = { state: "owned", handle: { reservation, turn: "turn", session: ref } };
  tree.write(path, JSON.stringify({ schemaVersion: 1, workers: [owned] }));
  f.live.snapshot.sessions = [f.row, live];
  expect(unwrap(await f.read())).toMatchObject({ legacy: [], otherRepositoryReservations: [] });
  f.live.snapshot.sessions = [f.row, { ...live, ref: legacyClaudeRef(ref.id) }];
  expect((await f.read()).ok).toBeFalse();
  f.live.snapshot.sessions = [f.row, live];
  reservation.generation = "other";
  tree.write(path, JSON.stringify({ schemaVersion: 1, workers: [owned] }));
  expect((await f.read()).ok).toBeFalse();
});

test("unknown creation cannot exempt two idle roots or make unsafe state readable", async () => {
  const f = fixture();
  const { generation } = unwrap(await f.read()).controllers[0]!;
  const reservation = { ...offer("alpha").request, repository: f.common, cwd: f.worker, slot: 1, source: LOCAL_CODEX,
    launchKey: "one", run: "alpha", generation };
  const path = "main/.git/spec-board/crew/reservations.json";
  const file = tree.write(path, JSON.stringify({ schemaVersion: 1, workers: [{ state: "outcome-unknown", reservation }] }));
  const root = (id: string) => runtimeSession({ source: LOCAL_CODEX, id }, { cwd: f.worker });
  f.live.snapshot.sessions = [f.row, root("one")];
  expect((await f.read()).ok).toBeTrue();
  f.live.snapshot.sessions = [f.row, root("one"), root("two")];
  expect((await f.read()).ok).toBeFalse();
  f.live.snapshot.sessions = [f.row];
  symlinkSync(file, file + ".tmp");
  expect((await f.read()).ok).toBeFalse();
});

test("the paired fixture samples live coverage and rechecks the active controller", async () => {
  const f = fixture();
  const controller = { cwd: f.cwd, current: async () => true };
  const git = registryGit(f.runner, attempts, {});
  const read = pairedRegistry(f, "alpha", controller, git);
  expect(unwrap(await read("first", lease)).legacy).toEqual([]);
  controller.current = async () => false;
  expect((await read("expired", lease)).ok).toBeFalse();
  controller.current = async () => true;
  f.live.snapshot.coverage = f.live.snapshot.coverage.slice(0, 1);
  expect((await read("missing", lease)).ok).toBeFalse();
});

test("unavailable participation and scope drift stop before Git or controller effects", async () => {
  const f = fixture();
  const calls: string[] = [];
  const read = registryReader(f.cwd, "alpha", f.native, {
    runner: { run(argv, options) { calls.push("git"); return f.runner.run(argv, options); } },
    capacity: f.port,
  });
  f.port.current = async () => { calls.push("current"); return true; };
  f.live.snapshot.coverage = [{ source: LOCAL_CODEX, state: "complete" },
    { source: legacyClaudeRef("peer").source, state: "unavailable", reason: "offline" }];
  expect((await read("unavailable", lease)).ok).toBeFalse();
  f.port.expected.repositories = [f.common];
  expect((await read("drift", lease)).ok).toBeFalse();
  expect(f.samples).toEqual(["unavailable"]);
  expect(calls).toEqual([]);
});

test("recovery verifies scope against the saved generation and cannot authorize a new request", async () => {
  const f = fixture();
  const { capacityScope, ...saved } = unwrap(await f.read()).controllers[0]!;
  if (!capacityScope) throw Error("missing pinned capacity");
  const current = { ...saved, capacityScope };
  const request = { ...offer("alpha").request, source: LOCAL_CODEX, cwd: f.worker };
  let checks = 0;
  const refresh = workerAuthority(saved, async sample => ({ ok: true, value: {
    sample, current, caller: saved.owner, state: "running", caps: { workers: 1, babysitters: 1 },
    selection: { request, specOwner: null }, coverage: "complete", legacy: [], otherRepositoryReservations: [],
  } }), () => { checks++; return lease(); });
  expect((await refresh(lease)).ok).toBeTrue();
  expect((await refresh(lease, request)).ok).toBeFalse();
  current.capacityScope = { ...capacityScope, repositories: [f.common] };
  expect((await refresh(lease)).ok).toBeFalse();
  expect(checks).toBe(1);
});
