import { readWorkerReservations } from "./worker-reservations";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { Result } from "../core/result";
import { MACHINE_WORKERS } from "../crew/machine";
import { removeWorker, reserveWorker, updateBackground, type ReservationContext, type ReservationRequest } from "../crew/reservations";
import { workerAuthority, type WorkerAuthorityEvidence, type WorkerRun } from "../crew/worker-authority";
import type { WorkerReservation } from "../crew/worker-ownership";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let run: WorkerRun;

beforeEach(() => {
  tree = createTree("crew-authority-");
  run = {
    repository: realpathSync(tree.root), run: "board", generation: "generation-1", runner: "Anton", spec: null,
    owner: { machine: "mac", user: "anton", session: { source: { runtime: "codex", key: "home" }, id: "same" } },
  };
});

afterEach(() => tree.cleanup());

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

function request(id = "3b", kind: "execute" | "babysit" = "execute"): ReservationRequest {
  return {
    machine: "mac", user: "anton", target: { spec: "alpha", kind, id }, source: { runtime: "claude", key: "home" },
    cwd: "/work/alpha", revision: "sha256:" + "a".repeat(64),
  };
}

type Legacy = WorkerAuthorityEvidence["legacy"][number];

function legacy(title: string, overrides: Partial<Legacy> = {}): Legacy {
  return { title, repository: run.repository, machine: "mac", run: "board", state: "working", ...overrides };
}

function other(slot: number, overrides: Partial<WorkerReservation> = {}): WorkerReservation {
  return {
    ...request(String(slot)), slot, repository: "/other", generation: "gen", run: "board", launchKey: String(slot), ...overrides,
  };
}

function evidence(sample: string, candidate?: ReservationRequest): WorkerAuthorityEvidence {
  return {
    sample, caller: run.owner, current: run, state: "running", caps: { workers: 2, babysitters: 1 },
    coverage: "complete", legacy: [], otherRepositoryReservations: [],
    selection: candidate && { request: structuredClone(candidate), specOwner: "anton" },
  };
}

function fixture(overrides: Partial<WorkerAuthorityEvidence> = {}): ReservationContext {
  return {
    ...run, runner: gitStub({ commonDir: tree.root }), projectDir: tree.root,
    refresh: workerAuthority(run, async (sample, verify, candidate) => {
      expect(verify().ok).toBeTrue();
      return { ok: true, value: { ...evidence(sample, candidate), ...overrides } };
    }),
  };
}

test("the pinned run and both identities must still agree for launch and for recovery", async () => {
  const delta: Partial<WorkerAuthorityEvidence> = {};
  const ctx = fixture(delta);
  const first = unwrap(await reserveWorker(ctx, request()));
  const saved = () => readFileSync(join(tree.root, "spec-board/crew/reservations.json"), "utf8");
  const before = saved();
  const { owner } = run;
  const replacements: WorkerRun["owner"][] = [
    { ...owner, machine: "other" }, { ...owner, user: "other" },
    { ...owner, session: { ...owner.session, id: "new" } },
    { ...owner, session: { ...owner.session, source: { runtime: "claude", key: "home" } } },
    { ...owner, session: { ...owner.session, source: { runtime: "codex", key: "different" } } },
  ];
  for (const current of [
    { ...run, run: "other" }, { ...run, repository: "/another" }, { ...run, generation: "next" },
    { ...run, runner: "other" }, { ...run, spec: "alpha" }, ...replacements.map(owner => ({ ...run, owner })),
  ]) {
    delta.current = current;
    expect((await reserveWorker(ctx, request("4"))).ok).toBeFalse();
    expect((await removeWorker(ctx, first, { kind: "withdrawn" })).ok).toBeFalse();
  }
  delta.current = run;
  for (const caller of replacements) {
    delta.caller = caller;
    expect((await readWorkerReservations(ctx)).ok).toBeFalse();
  }
  expect(saved()).toBe(before);
  run.owner.session.id = "changed-in-place";
  expect((await readWorkerReservations(ctx)).ok).toBeFalse();
});

test("only the freshly selected worker for the runner in scope may reserve", async () => {
  run.spec = "alpha";
  for (const state of ["paused", "stood-down", "finished"] as const) {
    expect((await reserveWorker(fixture({ state }), request())).ok).toBeFalse();
  }
  const target = request();
  for (const changed of [
    { ...target, machine: "other" }, { ...target, user: "other" },
    { ...target, target: { ...target.target, spec: "other" } },
  ]) expect((await reserveWorker(fixture(), changed)).ok).toBeFalse();
  for (const selection of [
    undefined, { request: target, specOwner: "another" }, { request: request("4"), specOwner: null },
    { request: { ...target, revision: "sha256:" + "b".repeat(64) }, specOwner: null },
  ]) expect((await reserveWorker(fixture({ selection }), request())).ok).toBeFalse();
  unwrap(await reserveWorker(fixture({ selection: { request: target, specOwner: null } }), target));
});

test("legacy titles block duplicate targets across runs and reduce the latest caps independently", async () => {
  const delta = {
    caps: { workers: 2, babysitters: 1 },
    legacy: [
      legacy("alpha execute phase-3B", { state: "unknown" }), legacy("alpha babysit A", { machine: "remote" }),
      legacy("alpha execute 4", { run: "another" }),
    ],
  };
  const ctx = fixture(delta);
  expect((await reserveWorker(ctx, request())).ok).toBeFalse();
  expect((await reserveWorker(ctx, request("4"))).ok).toBeFalse();
  unwrap(await reserveWorker(ctx, request("5")));
  expect((await reserveWorker(ctx, request("6"))).ok).toBeFalse();
  expect((await reserveWorker(ctx, request("B", "babysit"))).ok).toBeFalse();
  delta.caps = { workers: 0, babysitters: 2 };
  expect((await reserveWorker(ctx, request("a", "babysit"))).ok).toBeFalse();
  unwrap(await reserveWorker(ctx, request("B", "babysit")));
  expect(unwrap(await readWorkerReservations(ctx))).toHaveLength(2);
});

test("machine capacity includes local legacy jobs, foreign repositories and this repository exactly once", async () => {
  const delta = {
    legacy: [
      legacy("alpha execute 3b", { repository: "/other", state: "blocked" }),
      legacy("beta execute 2", { run: "other", state: "unknown" }),
      legacy("beta execute 3", { run: "other", state: "done" }),
      legacy("beta execute 4", { run: "other", state: "stopped" }),
      legacy("beta babysit B", { run: "other" }),
    ],
    otherRepositoryReservations: [
      ...Array.from({ length: MACHINE_WORKERS - 3 }, (_, i) => other(i + 1, { user: "other" })),
      other(7, { machine: "remote" }), other(8, request("B", "babysit")),
    ],
  };
  const ctx = fixture(delta);
  const first = unwrap(await reserveWorker(ctx, request()));
  unwrap(await updateBackground(ctx, first, { ...first, state: "outcome-unknown" }));
  expect(await reserveWorker(ctx, request("4"))).toMatchObject({ ok: false, reason: "machine capacity reached" });
  unwrap(await reserveWorker(ctx, request("A", "babysit")));
  delta.otherRepositoryReservations.shift();
  unwrap(await reserveWorker(ctx, request("4")));
});

test("partial or malformed evidence cannot free an existing slot", async () => {
  const first = unwrap(await reserveWorker(fixture(), request()));
  for (const ctx of [
    fixture({ coverage: "incomplete" }), fixture({ legacy: [legacy("alpha execute")] }),
    fixture({ legacy: [legacy("alpha status")] }), fixture({ otherRepositoryReservations: [first.reservation] }),
    fixture({ caps: { workers: -1, babysitters: 1 } }), fixture({ caps: { workers: 1, babysitters: 1.5 } }),
    { ...fixture(), refresh: workerAuthority(run, async () => { throw Error("unavailable"); }) },
  ]) {
    expect((await removeWorker(ctx, first, { kind: "withdrawn" })).ok).toBeFalse();
  }
  expect(unwrap(await readWorkerReservations(fixture()))).toEqual([first]);
});

test("a lost lease or reused evidence prevents authorization even for an unchanged generation", async () => {
  let cached: WorkerAuthorityEvidence | undefined;
  let reads = 0;
  let held = true;
  const refresh = workerAuthority(run, async sample => {
    reads++;
    cached ??= evidence(sample);
    held = false;
    return { ok: true, value: cached };
  });
  const verify = (): Result<true> => held ? { ok: true, value: true } : { ok: false, reason: "lost" };
  expect(await refresh(verify)).toEqual({ ok: false, reason: "lost" });
  expect((await refresh(verify)).ok).toBeFalse();
  expect(reads).toBe(1);
  expect((await refresh(() => ({ ok: true, value: true }))).ok).toBeFalse();
});
