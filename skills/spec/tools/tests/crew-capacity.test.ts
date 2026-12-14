import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MACHINE_WORKERS } from "../crew/machine";
import { reserveOnMachine } from "../crew/managed-run-capacity";
import type { ReservationContext } from "../crew/reservations";
import { reservationDocument, type ReservedWorker } from "../crew/reservations-document";
import { accountCapacity, validateCapacitySources, workerAuthority } from "../crew/worker-authority";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { SourceRef } from "../runtime/sessions";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { capacityFixture, exclusive, registryGit } from "./crew-capacity-fixture";
import { lease } from "./crew-registry-fixture";
import { offer, unwrap } from "./crew-tick-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let f: ReturnType<typeof capacityFixture>;
beforeEach(() => {
  tree = createTree("crew-capacity-");
  f = capacityFixture(tree);
});
afterEach(() => {
  tree.cleanup();
  expect(f.attempts).toEqual([]);
});

const peer = CLAUDE_CODE_SOURCE;
const absent = { source: peer, state: "verified-absent" } as const;
const unavailable = { source: peer, state: "unavailable", reason: "unverified" } as const;
const present = { source: LOCAL_CODEX, state: "complete" } as const;
const foreignFile = "other/.git/spec-board/crew/reservations.json";
const localFile = "main/.git/spec-board/crew/reservations.json";

function occupy(count: number, source: SourceRef = LOCAL_CODEX) {
  const workers: ReservedWorker[] = Array.from({ length: count }, (_, index) => ({
    state: "outcome-unknown",
    reservation: { ...offer("beta", String(index + 1)).request, source, cwd: f.other, repository: f.foreign,
      slot: index + 1, run: "beta", generation: "other", launchKey: "launch-" + index },
  }));
  return tree.write(foreignFile, JSON.stringify({ schemaVersion: 1, workers }));
}

async function preview(read = exclusive(f)) {
  const root = realpathSync(tree.root);
  const locks: boolean[] = [];
  const observe = f.port.observe;
  f.port.observe = async nonce => {
    locks.push(existsSync(join(root, "crew-capacity.lock")) && existsSync(join(f.common, "spec-board/workspace.lock")));
    return observe(nonce);
  };
  const before = unwrap(await read("preview", lease));
  const run = before.controllers[0]!;
  const request = { ...offer("alpha").request, cwd: f.worker, source: LOCAL_CODEX };
  const ctx: ReservationContext = {
    ...run, projectDir: f.cwd, runner: f.runner,
    refresh: workerAuthority(run, async (nonce, verify) => {
      const result = await read(nonce, verify);
      if (!result.ok) return result;
      return { ok: true, value: { ...result.value, current: result.value.controllers[0]!, caller: run.owner,
        selection: { request, specOwner: null }, state: "running", caps: { workers: 1, babysitters: 1 } } };
    }),
  };
  const reserve = () => reserveOnMachine(root, ctx, request);
  return { before, locks, reserve, run, file: join(root, localFile) };
}

test("five quiet unknown reservations allow exactly one new slot after a fresh read under both leases", async () => {
  const path = occupy(MACHINE_WORKERS - 1);
  const otherBytes = readFileSync(path);
  const { before, locks, reserve, file } = await preview();
  expect(before.otherRepositoryReservations).toHaveLength(MACHINE_WORKERS - 1);
  expect(existsSync(file)).toBeFalse();
  const saved = unwrap(await reserve());
  expect(saved).toMatchObject({ state: "starting", reservation: { slot: 1, source: LOCAL_CODEX } });
  expect(locks).toEqual([false, true]);
  expect(new Set(f.samples).size).toBe(2);
  const bytes = readFileSync(file, "utf8");
  expect(reservationDocument(bytes, f.common)).toEqual([saved]);
  expect(await reserve()).toMatchObject({ ok: false, reason: "worker target already reserved" });
  expect(readFileSync(file, "utf8")).toBe(bytes);
  expect(readFileSync(path)).toEqual(otherBytes);
});

test("a sixth reservation after preview blocks the write even without a live foreign session", async () => {
  occupy(MACHINE_WORKERS - 1);
  const { locks, reserve, file } = await preview();
  const path = occupy(MACHINE_WORKERS);
  const bytes = readFileSync(path);
  expect(await reserve()).toEqual({ ok: false, reason: "machine capacity reached" });
  expect(locks).toEqual([false, true]);
  expect(existsSync(file)).toBeFalse();
  expect(readFileSync(path)).toEqual(bytes);
});

test("unknown jobs count against the machine ceiling, including a peer with the same bare ID", async () => {
  occupy(MACHINE_WORKERS - 1);
  f.state.roster = JSON.stringify([{ kind: "background", id: "job", sessionId: f.native.own.id,
    name: "gamma execute 1", cwd: f.other, state: "unknown" }]);
  const { before, reserve } = await preview(f.reader);
  expect(before.legacy).toMatchObject([{ state: "unknown" }]);
  expect(await reserve()).toMatchObject({ ok: false, reason: "machine capacity reached" });
});

for (const [name, change] of Object.entries({
  unavailable: () => { f.live.snapshot.coverage = [present, unavailable]; },
  incomplete: () => { f.state.complete = false; },
  stale: () => { f.state.stale = true; },
  omission: () => { f.state.repositories.pop(); },
  duplicate: () => { f.state.repositories.push(f.state.repositories[0]!); },
  claims: () => { f.state.repositories[1]!.claims.push(peer); },
  registration: () => { f.state.repositories[1]!.registrations.push(peer); },
  launch: () => { f.state.repositories[1]!.launches.push({ source: peer, id: "held" }); },
  job: () => { f.state.repositories[1]!.jobs.push({ source: LOCAL_CODEX, id: "unaccounted" }); },
  reservation: () => { occupy(1, peer); },
  roster: () => { f.state.roster = "[]"; },
  live: () => { f.live.snapshot.sessions = [f.row, runtimeSession({ source: peer, id: "peer" }, { cwd: f.other })]; },
  persisted: () => {
    const ref = { source: peer, id: "other" };
    f.documents[sessionDocPath(ref)] = { ...f.doc, ref, mode: "execute", spec: "beta" };
  },
})) {
  test(name + " invalidates exclusive participation at observation and leased refresh", async () => {
    const read = exclusive(f);
    const { reserve, locks, file } = await preview(read);
    change();
    expect((await read("changed", lease)).ok).toBeFalse();
    expect((await reserve()).ok).toBeFalse();
    expect(locks).toEqual([false, false, true]);
    expect(existsSync(file)).toBeFalse();
  });
}

test("missing or aliased roots cannot certify an empty repository", async () => {
  const alias = join(f.other, "alias");
  for (const path of [join(f.other, "missing"), alias]) {
    if (path === alias) symlinkSync(f.foreign, path);
    f.port.expected.repositories = [f.common, path];
    f.state.repositories[1]!.repository = path;
    expect((await exclusive(f)("verify", lease)).ok).toBeFalse();
  }
});

test("complete peer coverage requires explicit roster data, unavailable coverage never implies absence", async () => {
  f.state.roster = undefined;
  expect((await f.read()).ok).toBeFalse();
  f.live.snapshot.coverage = [present, absent];
  expect((await f.read()).ok).toBeFalse();
  f.live.snapshot.coverage = [present, unavailable];
  expect((await f.read()).ok).toBeFalse();
});

test("lost machine lease during final authority check blocks persistence", async () => {
  const { run, file } = await preview();
  const request = { ...offer("alpha").request, cwd: f.worker, source: LOCAL_CODEX };
  const root = realpathSync(tree.root);
  const refresh = workerAuthority(run, async sample => ({ ok: true, value: {
    current: run, caller: run.owner, state: "running", caps: { workers: 1, babysitters: 1 },
    selection: { request, specOwner: null }, sample, coverage: "complete", legacy: [], otherRepositoryReservations: [],
  } }), () => {
    writeFileSync(join(root, "crew-capacity.lock"), "replacement");
    return lease();
  });
  expect((await reserveOnMachine(root, { ...run, projectDir: f.cwd, runner: f.runner, refresh }, request)).ok).toBeFalse();
  expect(existsSync(file)).toBeFalse();
});

test("source validation rejects a foreign machine, wrong source key and duplicate coverage", async () => {
  exclusive(f);
  const { expected } = f.port;
  const observed = await f.port.observe("sample");
  expect(validateCapacitySources(expected, observed, [present, absent], [LOCAL_CODEX])).toBeTrue();
  expect(validateCapacitySources(expected, { ...observed, machine: "remote" }, [present, absent], [])).toBeFalse();
  expect(validateCapacitySources(expected, observed, [present, absent], [{ ...LOCAL_CODEX, key: "other" }])).toBeFalse();
  expect(validateCapacitySources(expected, observed, [present, present], [])).toBeFalse();
});

test("an existing unknown local reservation survives unavailable participation without rewriting it", async () => {
  const { reserve, run, file } = await preview();
  const reservation = { ...offer("alpha", "2").request, repository: f.common, cwd: f.worker, source: LOCAL_CODEX,
    run: run.run, generation: run.generation, slot: 1, launchKey: "existing" };
  tree.write(localFile, JSON.stringify({ schemaVersion: 1, workers: [{ state: "outcome-unknown", reservation }] }));
  const bytes = readFileSync(file);
  expect(await reserve()).toMatchObject({ ok: false, reason: "crew capacity reached" });
  f.live.snapshot.coverage = [present, unavailable];
  expect((await reserve()).ok).toBeFalse();
  expect(readFileSync(file)).toEqual(bytes);
});

test("the same qualified session cannot hold reservations in two repositories", async () => {
  const { run } = await preview();
  const session = { source: LOCAL_CODEX, id: "worker" };
  function row(repository: string): ReservedWorker {
    return { state: "outcome-unknown", session, reservation: { ...offer("alpha").request, source: LOCAL_CODEX,
      repository, slot: 1, generation: run.generation, run: run.run, launchKey: "key" } };
  }
  const other = new Map([[f.foreign, [row(f.foreign)]]]);
  expect(accountCapacity({ current: run, local: [row(f.common)], other }, new Map(), []).ok).toBeFalse();
});

test("new foreign work during the controller recheck invalidates the observation", async () => {
  const read = exclusive(f);
  f.port.current = async () => { occupy(1); return true; };
  expect((await read("new-work", lease)).ok).toBeFalse();
});

test("a declared quiet repository with unverified claim files holds before any native recheck", async () => {
  const read = exclusive(f);
  f.port.current = async () => { f.attempts.push("current"); return true; };
  tree.write("other/.git/spec-board/claims/unknown.json", "{}");
  expect((await read("claims", lease)).ok).toBeFalse();
});

test("changing machine membership across restart cannot adopt an unknown slot", async () => {
  const paired = unwrap(await f.read()).controllers[0]!;
  const { run, file } = await preview();
  expect(run.generation).not.toBe(paired.generation);
  const reservation = { ...offer("alpha").request, cwd: f.worker, source: LOCAL_CODEX, repository: f.common,
    run: run.run, generation: run.generation, slot: 1, launchKey: "uncertain" };
  tree.write(localFile, JSON.stringify({ schemaVersion: 1, workers: [{ state: "outcome-unknown", reservation }] }));
  const bytes = readFileSync(file);
  expect((await f.open()("unchanged", lease)).ok).toBeTrue();
  f.port.expected.repositories = [f.common];
  f.state.repositories.pop();
  expect((await f.open()("pending", lease)).ok).toBeFalse();
  expect(readFileSync(file)).toEqual(bytes);
});

test("the Git-only fixture records rejected commands without forwarding them", () => {
  const attempts: string[] = [];
  const git = registryGit(f.runner, attempts, {});
  expect(() => git.run(["unexpected", "probe"])).toThrow("unexpected native request");
  expect(attempts).toEqual(["unexpected probe"]);
  expect(f.attempts).toEqual([]);
});
