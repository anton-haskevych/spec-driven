import { readWorkerReservations } from "./worker-reservations";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Result } from "../core/result";
import {
  recordNativeJob, removeWorker, reserveWorker, updateBackground,
  type ReservationContext, type ReservationRequest, type RunCapacity,
} from "../crew/reservations";
import { transaction } from "../crew/reservation-transaction";
import type { StartingWorker } from "../crew/worker-ownership";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const withdrawn = { kind: "withdrawn" } as const;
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
    target: { kind, spec: "alpha", id }, machine: "mac", user: "anton", source: { runtime: "claude", key: "home" },
    cwd: "/work/alpha", revision: "sha256:" + "a".repeat(64),
  };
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

test("a reservations file swapped for an identical copy during admission refuses the next worker", async () => {
  unwrap(await reserveWorker(fixture(), request()));
  const before = readFileSync(file, "utf8");
  const refresh = async () => {
    writeFileSync(file + ".new", before);
    renameSync(file + ".new", file);
    return { ok: true as const, value: capacity() };
  };
  expect((await reserveWorker(fixture({ refresh }), request("4"))).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(before);
  unwrap(await reserveWorker(fixture(), request("4")));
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

test("a lost launch keeps its slot until it is withdrawn, and a stale row cannot free the slot once it is reused", async () => {
  const first = unwrap(await reserveWorker(fixture(), request()));
  const lost = { ...first, state: "outcome-unknown" } as const;
  unwrap(await updateBackground(fixture(), first, lost));
  const second = unwrap(await reserveWorker(fixture(), request("4")));
  expect((await reserveWorker(fixture(), request())).ok).toBeFalse();
  expect((await reserveWorker(fixture(), request("5"))).ok).toBeFalse();
  expect((await removeWorker(fixture(), first, withdrawn)).ok).toBeFalse();
  unwrap(await removeWorker(fixture(), lost, withdrawn));
  const replacement = unwrap(await reserveWorker(fixture(), request()));
  expect(replacement.reservation.slot).toBe(1);
  expect(replacement.reservation.launchKey).not.toEqual(first.reservation.launchKey);
  expect((await removeWorker(fixture(), lost, withdrawn)).ok).toBeFalse();
  expect(unwrap(await readWorkerReservations(fixture()))).toEqual([second, replacement]);
  for (const row of [second, replacement]) unwrap(await removeWorker(fixture(), row, withdrawn));
  expect(existsSync(file)).toBeFalse();
});

test("a worker cannot disappear without a stated cause", async () => {
  unwrap(await reserveWorker(fixture(), request()));
  const before = readFileSync(file, "utf8");
  const dropped = await transaction(fixture(), ({ workers }) => { workers.pop(); return { ok: true, value: true }; });
  expect(dropped.ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(before);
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
    expect((await updateBackground(ctx, first, { ...first, state: "outcome-unknown" })).ok).toBeFalse();
    expect((await removeWorker(ctx, first, withdrawn)).ok).toBeFalse();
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
  expect((await removeWorker(spec, board, withdrawn)).ok).toBeFalse();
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
  expect((await removeWorker(ctx, first, withdrawn)).ok).toBeFalse();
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
  const ctx = fixture({ background: true });
  const sent = async (id: string) => {
    const row = unwrap(await reserveWorker(ctx, { ...request(id), source: { runtime: "codex", key: "home" }, cwd: "/work/" + id }));
    const next = { ...row, state: "outcome-unknown" } as const;
    unwrap(await updateBackground(ctx, row, next));
    return next;
  };
  const owned = ({ reservation }: StartingWorker, turn: string) =>
    ({ state: "owned", handle: { reservation, session: { source: reservation.source, id: "worker" }, turn } } as const);
  const [first, second] = [await sent("3b"), await sent("4")];
  unwrap(await recordNativeJob(ctx, first, owned(first, "first")));
  expect((await recordNativeJob(ctx, second, owned(second, "later"))).ok).toBeFalse();
  expect(unwrap(await readWorkerReservations(ctx))).toEqual([owned(first, "first"), second]);
});
