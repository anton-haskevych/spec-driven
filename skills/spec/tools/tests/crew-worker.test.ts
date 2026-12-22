import { describe, expect, test } from "bun:test";
import type { OwnedWorker, StartingWorker, WorkerHandle, WorkerReservation } from "../crew/worker-ownership";
import { reconcileLaunch } from "./support/crew/launch-proof";
import { reconcileWorker, type WorkerDecision } from "./support/crew/worker-reconcile";
import type { WorkerObservation } from "../crew/worker-observation";

function reservation(patch: Partial<WorkerReservation> = {}): WorkerReservation {
  return {
    repository: "repo", run: "checkout", generation: "run-1", launchKey: "launch-1",
    target: { kind: "execute", spec: "checkout", id: "3b" }, slot: 1,
    machine: "mac", user: "anton", source: { runtime: "codex", key: "home" },
    cwd: "/work/checkout", revision: "sha256:" + "a".repeat(64), ...patch,
  };
}

function handle(saved = reservation()): WorkerHandle {
  return { reservation: saved, session: { source: saved.source, id: "session" }, turn: "first" };
}

const owned: OwnedWorker = { state: "owned", handle: handle() };
const interrupt = { action: "interrupt", id: "stop-1" } as const;
const archive = { action: "archive", id: "archive-1" } as const;
const children = { foreground: "clear", yielded: "clear", descendants: "clear" } as const;
const facts = { kind: "execute", tree: "/work/checkout", dirty: false, pushed: true, handedOff: true, claimLive: false } as const;
const completion = { handle: handle(), text: "Crew: needs you 0 · next nothing", facts };

function read(patch: Partial<WorkerObservation> = {}): WorkerObservation {
  return { handle: handle(), newestTurn: "first", activity: "completed", children, completion, ...patch };
}

function held(decision: WorkerDecision): OwnedWorker {
  if (decision.capacity !== "hold") throw Error("unexpected slot release");
  return decision.worker;
}

describe("recover one reserved launch", () => {
  const saved: StartingWorker = { state: "starting", reservation: reservation() };
  const created = { kind: "created", ...handle() } as const;
  const notCreated = { kind: "not-created", reservation: reservation() } as const;

  test("a lost response and a second disconnected read retain the target and slot until the launch key resolves", () => {
    const lost = reconcileLaunch(saved);
    expect(lost).toEqual({ capacity: "hold", worker: { ...saved, state: "outcome-unknown" } });
    if (lost.capacity !== "hold" || !("reservation" in lost.worker)) throw Error("expected unresolved start");
    expect(reconcileLaunch(lost.worker)).toEqual(lost);
    expect(reconcileLaunch(lost.worker, created)).toEqual({ capacity: "hold", worker: owned });
    expect(reconcileLaunch(lost.worker, notCreated)).toEqual({ capacity: "release", reason: "not-created" });
  });

  test("partial creation pins a session even if turn start disconnects", () => {
    const partial = reconcileLaunch(saved, { ...created, turn: undefined });
    if (partial.capacity !== "hold" || !("reservation" in partial.worker)) throw Error("expected unresolved turn");
    expect(partial.worker.session).toEqual(created.session);
    expect(reconcileLaunch(partial.worker, notCreated)).toEqual(partial);
    expect(reconcileLaunch(partial.worker, { ...created, session: { ...created.session, id: "other" } })).toEqual(partial);
    expect(reconcileLaunch(partial.worker, created)).toEqual({ capacity: "hold", worker: owned });
  });

  test("different invocation, host, source, slot, target, location or release cannot reconcile or free an old start", () => {
    const changes: Partial<WorkerReservation>[] = [
      { repository: "other" }, { run: "board" }, { generation: "next" }, { launchKey: "retry" },
      { machine: "other" }, { user: "other" }, { slot: 2 }, { target: { ...saved.reservation.target, id: "4" } },
      { cwd: "/work/other" }, { revision: "sha256:" + "b".repeat(64) },
      { source: { runtime: "claude", key: "home" } }, { source: { runtime: "codex", key: "other" } },
    ];
    for (const change of changes) {
      const other = reservation(change);
      expect(reconcileLaunch(saved, { ...created, ...handle(other) })).toEqual(reconcileLaunch(saved));
      expect(reconcileLaunch(saved, { ...notCreated, reservation: other })).toEqual(reconcileLaunch(saved));
      expect(reconcileWorker(owned, read({ handle: handle(other) }), archive)).toMatchObject({ capacity: "hold", kind: "attention" });
    }
  });

  test("a matching launch key alone cannot adopt a different source or an empty native ID", () => {
    for (const session of [{ ...created.session, id: "" }, handle(reservation({ source: { runtime: "claude", key: "home" } })).session]) {
      expect(reconcileLaunch(saved, { ...created, session })).toEqual(reconcileLaunch(saved));
    }
  });
});

describe("reconcile an owned turn", () => {
  test("control follows the saved source and session even if the controller changed hosts", () => {
    const saved = handle(reservation({ source: { runtime: "claude", key: "home" } }));
    const worker: OwnedWorker = { state: "owned", handle: saved };
    const running = read({ handle: saved, activity: "running" });
    expect(reconcileWorker(worker, running, interrupt)).toMatchObject({ kind: "control", request: { ...interrupt, handle: saved } });
    for (const session of [handle().session, { ...saved.session, id: "other" }]) {
      const other = { ...running, handle: { ...saved, session } };
      expect(reconcileWorker(worker, other, interrupt)).toMatchObject({ capacity: "hold", kind: "attention" });
    }
  });

  test("missing and unknown observations cannot authorize interruption, completion or release", () => {
    for (const observation of [undefined, read({ newestTurn: "" }), read({ activity: "unknown" }), read({ completion: undefined })]) {
      expect(reconcileWorker(owned, observation, archive)).toMatchObject({ capacity: "hold", worker: owned, kind: "attention" });
    }
  });

  test("approval, input and error need attention and never imply permission to act", () => {
    for (const attention of ["approval", "input", "error"] as const) {
      const current = read({ activity: "running", attention });
      expect(reconcileWorker(owned, current, interrupt)).toEqual({ capacity: "hold", worker: owned, kind: "attention", reason: attention });
    }
  });

  test("a later turn fences interrupt, final text and even a delayed acknowledgement across reconnects", () => {
    const pending = held(reconcileWorker(owned, read(), archive));
    for (const worker of [owned, pending]) {
      const later = read({ newestTurn: "later", control: { ...archive, handle: handle(), outcome: "acknowledged" } });
      const decision = reconcileWorker(worker, later, archive);
      expect(decision).toMatchObject({ capacity: "hold", kind: "attention", worker: { state: "superseded" } });
      expect(reconcileWorker(worker, { ...later, activity: "running", handle: { ...handle(), turn: "later" } }, interrupt)).toEqual(decision);
      expect(reconcileWorker(held(decision), read({ control: later.control }), archive)).toEqual(decision);
    }
  });

  test("an interrupt acknowledgement holds capacity even after the worker stops", () => {
    const running = read({ activity: "running" });
    const stop = reconcileWorker(owned, running, interrupt);
    expect(stop).toMatchObject({ kind: "control", request: interrupt, worker: { state: "stopping" } });
    const control = { ...interrupt, handle: handle(), outcome: "acknowledged" } as const;
    expect(reconcileWorker(held(stop), { ...running, control: { ...control, outcome: "failed" } }, interrupt))
      .toMatchObject({ capacity: "hold", kind: "attention", worker: { state: "control-outcome-unknown", pending: interrupt } });
    expect(reconcileWorker(held(stop), { ...running, control }, interrupt)).toMatchObject({ capacity: "hold", kind: "wait" });
    for (const activity of ["failed", "interrupted"] as const) {
      expect(reconcileWorker(held(stop), read({ activity, control }), archive)).toMatchObject({ capacity: "hold", kind: "attention" });
    }
  });
});

describe("verify cleanup and close-out", () => {
  test("unverified foreground, yielded and descendant cleanup each block archive and release", () => {
    const pending = held(reconcileWorker(owned, read(), archive));
    for (const field of ["foreground", "yielded", "descendants"]) {
      for (const state of ["present", "unknown"]) {
        const evidence = read({ children: { ...children, [field]: state }, control: { ...archive, handle: handle(), outcome: "acknowledged" } });
        for (const worker of [owned, pending]) {
          expect(reconcileWorker(worker, evidence, archive)).toMatchObject({ capacity: "hold", kind: "attention" });
        }
      }
    }
  });

  test("only an exact owned report in the assigned checkout can enter close-out", () => {
    for (const patch of [{ handle: { ...handle(), turn: "later" } }, { facts: { ...facts, tree: "/other" } }]) {
      expect(reconcileWorker(owned, read({ completion: { ...completion, ...patch } }), archive)).toMatchObject({ kind: "attention" });
    }
    for (const patch of [{ dirty: true }, { pushed: false }, { handedOff: false }, { claimLive: true }]) {
      const evidence = read({ completion: { ...completion, facts: { ...facts, ...patch } } });
      expect(reconcileWorker(owned, evidence, archive)).toMatchObject({ capacity: "hold", kind: "close-out", verdict: { kind: "missing" } });
    }
    const noReport = read({ completion: { ...completion, text: "All done." } });
    expect(reconcileWorker(owned, noReport, archive)).toMatchObject({ kind: "close-out", verdict: { kind: "missing" } });
  });

  test("a babysitter with a live claim stays put even when it reports completion", () => {
    const sitter = handle(reservation({ target: { kind: "babysit", spec: "checkout", id: "B" } }));
    const worker: OwnedWorker = { state: "owned", handle: sitter };
    const report = read({ handle: sitter, completion: { handle: sitter, facts: { kind: "babysit", claimLive: true }, text: "Waiting." } });
    expect(reconcileWorker(worker, report, archive)).toMatchObject({ capacity: "hold", kind: "close-out", verdict: { kind: "waiting" } });
  });

  test("failed or unconfirmed control keeps the slot and blocks retries until the exact archive succeeds", () => {
    const planned = reconcileWorker(owned, read(), archive);
    expect(planned).toMatchObject({ capacity: "hold", kind: "control", request: archive, worker: { state: "archive-pending" } });
    const pending = held(planned);
    const ack = { ...archive, handle: handle(), outcome: "acknowledged" } as const;
    const stale = { ...ack, handle: { ...handle(), turn: "later" } };
    for (const control of [undefined, stale, { ...ack, id: "other" }, { ...ack, action: "interrupt" }, { ...ack, outcome: "failed" }] as const) {
      const lost = reconcileWorker(pending, control && read({ control }), archive);
      expect(lost).toMatchObject({ capacity: "hold", kind: "attention", worker: { state: "control-outcome-unknown", pending: archive } });
      expect(reconcileWorker(held(lost), read({ control: ack }))).toMatchObject({ capacity: "release", kind: "closed", verdict: { kind: "ok" } });
    }
  });
});
