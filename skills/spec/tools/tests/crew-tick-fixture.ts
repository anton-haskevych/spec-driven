import { expect } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import type { Result } from "../core/result";
import { machineIndex } from "../crew/machine-index";
import { managedTick, type ManagedTickContext, type ManagedTickPorts } from "./support/crew/managed-tick";
import type { ManagedOffer, ManagedTickWorld } from "../crew/managed-tick-picks";
import { type ReservationContext, type RunCapacity } from "../crew/reservations";
import type { RunFile } from "../crew/run-state";
import type { WorkerRun } from "../crew/worker-authority";
import type { WorkerReservation } from "../crew/worker-ownership";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { specLayout } from "../pr/groups";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { readyRow, specFixture } from "./board-factories";
import { phaseEdges, phaseState } from "./factories";
import { enrolled } from "./machine-fixture";
import { codexSource } from "./runtime-claim-factories";
import { gitStub } from "./stub-runner";
import { type Tree } from "./tree";

export function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

export function run(overrides: Partial<RunFile> = {}): RunFile {
  return { state: "running", runner: "anton", launched: [], unanswered: [], caps: { workers: 3, babysitters: 1 }, ...overrides };
}

export function offer(spec: string, id = "1", kind: "execute" | "babysit" = "execute"): ManagedOffer {
  return {
    owner: null, hold: kind === "babysit",
    request: {
      machine: "mac", user: "anton", source: { runtime: "codex", key: "home" },
      cwd: "/work/" + [spec, kind, id].join("-"), revision: "sha256:" + "a".repeat(64),
      target: { kind, spec, id },
    },
  };
}

export function world(...authorizedOffers: ManagedOffer[]): ManagedTickWorld {
  const names = new Set(authorizedOffers.map(o => o.request.target.spec));
  const states = new Map([...names].map(spec => [spec, specFixture(spec, {
    phases: [phaseState(), phaseState({ id: "2" })],
  }).state]));
  const layouts = new Map([...states].map(([spec, state]) => [spec, specLayout(state)]));
  const ready = authorizedOffers.flatMap(({ request: { target } }) =>
    target.kind === "execute" ? [readyRow({ spec: target.spec, phase: target.id })] : []);
  return { run: run(), otherRuns: [], held: [], ready, states, layouts, authorizedOffers, questions: [] };
}

export function lanes(): ManagedTickWorld {
  const ids = ["1a", "2", "3", "4"];
  const phases = ids.map((id, i) => phaseState({ id, edges: phaseEdges({
    pr: ["A", "A", "B", "C"][i], needs: id === "4" ? ["1a"] : [],
  }) }));
  const { state } = specFixture("alpha", { phases });
  const layout = specLayout(state, { cutFrom: "c0ffee", shipAlone: [] });
  return {
    ...world(...ids.map(id => offer("alpha", id)), offer("beta")),
    run: run({ spec: "alpha" }), states: new Map([["alpha", state]]), layouts: new Map([["alpha", layout]]),
  };
}

export function fixture(tree: Tree, sample: ManagedTickWorld, root = tree.root) {
  const existing = machineIndex(realpathSync(tree.root));
  if (!existing?.repositories.includes(realpathSync(root))) {
    enrolled(tree.root, [root], [LOCAL_CODEX, CLAUDE_CODE_SOURCE, codexSource, { runtime: "codex", key: "home" }, { runtime: "claude", key: "home" }]);
  }
  const capacity: RunCapacity = {
    repository: realpathSync(root), run: sample.run.spec ?? "board", generation: "one",
    capsAfterUnreservedWork: { ...sample.run.caps }, otherMachineWorkers: 0,
  };
  const ctx: ReservationContext = {
    ...capacity, projectDir: "/work", runner: gitStub({ commonDir: root }),
    refresh: async () => ({ ok: true, value: capacity }),
  };
  const launched: WorkerReservation[] = [];
  const holds: boolean[] = [];
  const expected: WorkerRun = {
    repository: capacity.repository, run: capacity.run, generation: capacity.generation,
    runner: "anton", spec: sample.run.spec ?? null,
    owner: { machine: "mac", user: "anton", session: { source: { runtime: "claude", key: "home" }, id: "owner" } },
  };
  const input: ManagedTickContext = {
    projectDir: ctx.projectDir, runner: ctx.runner, expected, sharedMachineDir: realpathSync(tree.root),
  };
  const ports: ManagedTickPorts = {
    read: sampleReader(sample, expected, capacity),
    launch: async (reservation, hold) => {
      holds.push(hold);
      launched.push(reservation);
      return { kind: "created", reservation, session: { source: reservation.source, id: reservation.launchKey }, turn: "1" };
    },
  };
  const tick = async () => unwrap(await managedTick(input, ports));
  return { ctx, capacity, ports, launched, holds, tick, input };
}

function sampleReader(sample: ManagedTickWorld, expected: WorkerRun, capacity: RunCapacity): ManagedTickPorts["read"] {
  return async (nonce, verify, request) => {
    expect(verify().ok).toBeTrue();
    const job = sample.authorizedOffers.find(o => o.request.target.spec === request?.target.spec
      && o.request.target.kind === request.target.kind && o.request.target.id === request.target.id);
    const state = sample.run.state;
    if (state !== "running" && state !== "stood-down" && state !== "finished" && state !== "paused") {
      return { ok: false, reason: "unknown run state" };
    }
    return { ok: true, value: {
      sample: nonce, world: sample, caller: expected.owner, current: { ...expected, generation: capacity.generation },
      state, caps: sample.run.caps, coverage: "complete", otherRepositoryReservations: [],
      legacy: [
        ...sample.run.launched.map(({ title }) => ({
          title, repository: capacity.repository, run: capacity.run, state: "working" as const, machine: "mac",
        })),
        ...Array.from({ length: capacity.otherMachineWorkers }, (_, i) => ({
          title: "another execute " + (i + 1), repository: "/another", run: "other", state: "working" as const, machine: "mac",
        })),
      ],
      selection: job && { request: job.request, specOwner: job.owner, hold: job.hold },
    } };
  };
}
