import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Result } from "../core/result";
import {
  observeReservedWorker, readWorkerReservations, recoverWorkerLaunch, reserveWorker,
  type ReservationContext, type ReservationRequest, type RunCapacity,
} from "../crew/reservations";
import type { StartingWorker, WorkerHandle } from "../crew/worker-ownership";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let file: string;
beforeEach(() => {
  tree = createTree("crew-reservations-");
  file = join(tree.root, "spec-board/crew/reservations.json");
});
afterEach(() => tree.cleanup());

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

function capacity(overrides: Partial<RunCapacity> = {}): RunCapacity {
  return {
    run: "board", generation: "run-1", repository: realpathSync(tree.root),
    capsAfterUnreservedWork: { workers: 2, babysitters: 1 }, otherMachineWorkers: 0, ...overrides,
  };
}

function fixture(overrides: Partial<ReservationContext> = {}): ReservationContext {
  return {
    ...capacity(), projectDir: "/project", runner: gitStub({ commonDir: tree.root }),
    refresh: async () => ({ ok: true, value: capacity() }),
    ...overrides,
  };
}

function request(id = "3b", kind: "execute" | "babysit" = "execute"): ReservationRequest {
  return {
    target: { kind, spec: "alpha", id }, machine: "mac", user: "anton", source: { runtime: "codex", key: "home" },
    cwd: "/work/alpha", revision: "sha256:" + "a".repeat(64),
  };
}

function handle({ reservation }: StartingWorker): WorkerHandle {
  return { reservation, session: { source: reservation.source, id: "worker" }, turn: "first" };
}

test("simultaneous ticks and linked checkouts cannot reserve a target twice or take the last slot twice", async () => {
  const ctx = fixture();
  const other = fixture({ projectDir: "/linked" });
  const first = reserveWorker(ctx, request());
  expect((await reserveWorker(other, request())).ok).toBeFalse();
  expect(unwrap(await first).reservation.slot).toBe(1);
  expect((await reserveWorker(other, request("3B"))).ok).toBeFalse();
  const both = await Promise.all([reserveWorker(ctx, request("4")), reserveWorker(other, request("5"))]);
  expect(both.filter(r => r.ok)).toHaveLength(1);
  expect((await reserveWorker(other, request("6"))).ok).toBeFalse();
  expect(unwrap(await readWorkerReservations(ctx))).toHaveLength(2);
});

test("PR groups have their own cap and preserve legacy and unfamiliar run sections byte for byte", async () => {
  const legacy = "---\nstate: running\n---\n## Launched\n- old · alpha execute 2 · then\n\n## Future\ndata\n";
  const path = tree.write("spec-board/crew/run.md", legacy);
  const sitter = unwrap(await reserveWorker(fixture(), request("3b", "babysit")));
  expect(sitter.reservation.slot).toBe(1);
  expect((await reserveWorker(fixture(), request("B", "babysit"))).ok).toBeFalse();
  expect(unwrap(await reserveWorker(fixture(), request())).reservation.slot).toBe(1);
  expect(readFileSync(path, "utf8")).toBe(legacy);
});

test("a restart recovers a lost response without blind relaunch, stale proofs cannot free a reused slot", async () => {
  const first = unwrap(await reserveWorker(fixture(), request()));
  expect(unwrap(await readWorkerReservations(fixture()))).toEqual([first]);
  const lost = { ...first, state: "outcome-unknown" } as const;
  expect(unwrap(await recoverWorkerLaunch(fixture(), first))).toEqual({ capacity: "hold", worker: lost });
  const second = unwrap(await reserveWorker(fixture(), request("4")));
  expect((await reserveWorker(fixture(), request())).ok).toBeFalse();
  expect((await reserveWorker(fixture(), request("5"))).ok).toBeFalse();
  const proof = { kind: "not-created", reservation: first.reservation } as const;
  expect((await recoverWorkerLaunch(fixture(), first, proof)).ok).toBeFalse();
  expect(unwrap(await recoverWorkerLaunch(fixture(), lost, { ...proof, reservation: second.reservation })).capacity).toBe("hold");
  expect(unwrap(await recoverWorkerLaunch(fixture(), lost, proof)).capacity).toBe("release");
  const replacement = unwrap(await reserveWorker(fixture(), request()));
  expect(replacement.reservation.slot).toBe(1);
  expect(replacement.reservation.launchKey).not.toEqual(first.reservation.launchKey);
  expect((await recoverWorkerLaunch(fixture(), lost, proof)).ok).toBeFalse();
  expect(unwrap(await readWorkerReservations(fixture()))).toEqual([second, replacement]);
});

test("partial and complete creation retain ownership through restart and control uncertainty", async () => {
  const first = unwrap(await reserveWorker(fixture(), request()));
  const created = { kind: "created", ...handle(first) } as const;
  const partial = { ...first, state: "outcome-unknown", session: created.session } as const;
  unwrap(await recoverWorkerLaunch(fixture(), first, { ...created, turn: undefined }));
  expect(unwrap(await readWorkerReservations(fixture()))).toEqual([partial]);
  const proof = { kind: "not-created", reservation: first.reservation } as const;
  expect(unwrap(await recoverWorkerLaunch(fixture(), partial, proof)).capacity).toBe("hold");
  unwrap(await recoverWorkerLaunch(fixture(), partial, created));
  const worker = { state: "owned", handle: handle(first) } as const;
  expect(unwrap(await readWorkerReservations(fixture()))).toEqual([worker]);
  const running = { handle: worker.handle, newestTurn: "first", activity: "running" } as const;
  const pending = { action: "interrupt", id: "stop" } as const;
  unwrap(await observeReservedWorker(fixture(), worker, running, pending));
  expect((await observeReservedWorker(fixture(), worker, running, pending)).ok).toBeFalse();
  const stopping = { ...worker, state: "stopping", pending } as const;
  unwrap(await observeReservedWorker(fixture(), stopping));
  expect(unwrap(await readWorkerReservations(fixture()))).toEqual([{ ...stopping, state: "control-outcome-unknown" }]);
  expect((await reserveWorker(fixture(), request())).ok).toBeFalse();
});

test("only exact archive acknowledgement with verified close-out clears an owned slot", async () => {
  const first = unwrap(await reserveWorker(fixture(), request()));
  const worker = { state: "owned", handle: handle(first) } as const;
  unwrap(await recoverWorkerLaunch(fixture(), first, { kind: "created", ...worker.handle }));
  const facts = { kind: "execute", tree: first.reservation.cwd, dirty: false, pushed: true, handedOff: true, claimLive: false } as const;
  const completion = { handle: worker.handle, text: "Crew: needs you 0 · next nothing", facts };
  const read = { handle: worker.handle, newestTurn: "first", activity: "completed", completion,
    children: { foreground: "clear", yielded: "clear", descendants: "clear" } } as const;
  const pending = { action: "archive", id: "close" } as const;
  expect(unwrap(await observeReservedWorker(fixture(), worker, read, pending)).kind).toBe("control");
  const archived = { ...worker, state: "archive-pending", pending } as const;
  expect(unwrap(await readWorkerReservations(fixture()))).toEqual([archived]);
  const control = { ...pending, handle: worker.handle, outcome: "acknowledged" } as const;
  expect(unwrap(await observeReservedWorker(fixture(), archived, { ...read, control })).capacity).toBe("release");
  expect(existsSync(file)).toBeFalse();
});

test("a stale run generation, repository or unavailable authority cannot reserve, adopt or release", async () => {
  const first = unwrap(await reserveWorker(fixture(), request()));
  const before = readFileSync(file, "utf8");
  const next = capacity({ generation: "next" });
  for (const ctx of [
    fixture({ generation: "old" }),
    fixture({ repository: "/other" }),
    fixture({ refresh: async () => ({ ok: false, reason: "coverage missing" }) }),
    fixture({ refresh: async () => ({ ok: true, value: next }) }),
    fixture({ ...next, refresh: async () => ({ ok: true, value: next }) }),
  ]) {
    expect((await reserveWorker(ctx, request("4"))).ok).toBeFalse();
    expect((await recoverWorkerLaunch(ctx, first, { kind: "created", ...handle(first) })).ok).toBeFalse();
    expect((await recoverWorkerLaunch(ctx, first, { kind: "not-created", reservation: first.reservation })).ok).toBeFalse();
  }
  expect(readFileSync(file, "utf8")).toBe(before);
});

test("refresh combines machine occupancy across runs with existing reservations and legacy capacity", async () => {
  const board = unwrap(await reserveWorker(fixture(), request()));
  const project = capacity({ run: "alpha", otherMachineWorkers: 5 });
  const spec = fixture({ ...project, refresh: async () => ({ ok: true, value: project }) });
  expect((await reserveWorker(spec, request("4"))).ok).toBeFalse();
  project.otherMachineWorkers = 4;
  expect((await reserveWorker(spec, request())).ok).toBeFalse();
  project.capsAfterUnreservedWork.workers = 0;
  expect((await reserveWorker(spec, request("4"))).ok).toBeFalse();
  project.capsAfterUnreservedWork.workers = 1;
  const scoped = unwrap(await reserveWorker(spec, request("4")));
  expect(scoped.reservation.slot).toBe(1);
  expect(unwrap(await readWorkerReservations(spec))).toEqual([scoped]);
  expect((await recoverWorkerLaunch(spec, board, { kind: "not-created", reservation: board.reservation })).ok).toBeFalse();
  expect(unwrap(await readWorkerReservations(fixture()))).toEqual([board]);
});

test("losing the workspace lease during refresh preserves another controller's token and writes nothing", async () => {
  const lock = join(tree.root, "spec-board/workspace.lock");
  const ctx = fixture({ refresh: async verify => {
    expect(verify().ok).toBeTrue();
    writeFileSync(lock, "replacement");
    return { ok: true, value: capacity() };
  } });
  expect((await reserveWorker(ctx, request())).ok).toBeFalse();
  expect(readFileSync(lock, "utf8")).toBe("replacement");
  expect(existsSync(file)).toBeFalse();
});

test("a competing update during refresh survives compare-and-swap", async () => {
  const first = unwrap(await reserveWorker(fixture(), request()));
  const replacement = JSON.stringify({ schemaVersion: 1, workers: [{ ...first, state: "outcome-unknown" }] });
  const ctx = fixture({ refresh: async () => {
    writeFileSync(file, replacement);
    return { ok: true, value: capacity() };
  } });
  expect((await recoverWorkerLaunch(ctx, first, { kind: "not-created", reservation: first.reservation })).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(replacement);
});

test("malformed, ambiguous or newer reservations cannot be discarded to regain capacity", async () => {
  const first = unwrap(await reserveWorker(fixture(), request()));
  const reservation = first.reservation;
  for (const text of [
    "{", JSON.stringify({ schemaVersion: 2, workers: [first] }),
    ...[[first, first], [{ ...first, state: "future" }], [{ ...first, pending: true }],
      [{ ...first, reservation: { ...reservation, target: { ...reservation.target, kind: "status" } } }],
      [{ ...first, reservation: { ...reservation, source: { runtime: "other", key: "home" } } }],
      [{ ...first, reservation: { ...reservation, repository: "/elsewhere" } }]]
      .map(workers => JSON.stringify({ schemaVersion: 1, workers })),
  ]) {
    writeFileSync(file, text);
    expect((await reserveWorker(fixture(), request("4"))).ok).toBeFalse();
    expect(readFileSync(file, "utf8")).toBe(text);
  }
});

test("a redirected crew directory cannot write reservations elsewhere", async () => {
  tree.write("spec-board/other/keep", "unchanged");
  symlinkSync("other", join(tree.root, "spec-board/crew"));
  expect((await reserveWorker(fixture(), request())).ok).toBeFalse();
  expect(existsSync(file)).toBeFalse();
});

test("the launch cannot change targets while the original request is being verified", async () => {
  const input = request();
  const ctx = fixture({ refresh: async (_verify, candidate) => {
    expect(candidate?.target.id).toBe("3b");
    input.target.id = "4";
    return { ok: true, value: capacity() };
  } });
  const saved = unwrap(await reserveWorker(ctx, input));
  expect(saved.reservation.target.id).toBe("3b");
  expect(unwrap(await readWorkerReservations(fixture()))).toEqual([saved]);
});

test("one worker session cannot satisfy two launches, even with another turn", async () => {
  const first = unwrap(await reserveWorker(fixture(), request()));
  const second = unwrap(await reserveWorker(fixture(), request("4")));
  unwrap(await recoverWorkerLaunch(fixture(), first, { kind: "created", ...handle(first) }));
  const duplicate = { kind: "created", ...handle(second), turn: "later" } as const;
  expect((await recoverWorkerLaunch(fixture(), second, duplicate)).ok).toBeFalse();
  expect(unwrap(await readWorkerReservations(fixture()))[1]).toEqual(second);
});
