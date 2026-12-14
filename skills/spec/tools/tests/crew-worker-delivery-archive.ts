import { expect } from "bun:test";
import { isDeepStrictEqual } from "node:util";
import { readIfPresent } from "../claims/atomic-file";
import { gitAt, stateDirIn } from "../core/git";
import { reservationDocument } from "../crew/reservations-document";
import { workerAuthority, type WorkerRun } from "../crew/worker-authority";
import { controlReservedWorker, type WorkerControlPort } from "../crew/worker-control";
import { sameWorker } from "../crew/worker-ownership";
import { planSourceOf } from "../plan/read-plans";
import { deliveryOrigin, readDelivery } from "../runtime/codex/crew-delivery";
import { crewWorkerReader, pending } from "../runtime/codex/crew-worker-read";
import { cleanupChecks } from "../runtime/codex/worker-cleanup";
import { observeWorker } from "../runtime/codex/worker-observe";
import { workerPublication } from "../runtime/codex/worker-publication";
import { loadProtectedWorkspaces } from "../workspaces/list";
import type { registryFixture } from "./crew-registry-fixture";
import { unwrap } from "./crew-tick-fixture";
import type { workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { publishWorker } from "./crew-worker-publication";
import type { WorkingCopy } from "./git-repo";
import { runtimeSession } from "./runtime-claim-factories";

type Outcome = "acknowledged" | "changed turn" | "ambiguous" | "continued";

export async function checkDeliveryArchive(f: ReturnType<typeof workerPassFixture>, registry: ReturnType<typeof registryFixture>,
  registered: WorkerRun, worker: WorkingCopy, outcome: Outcome) {
  const { controller, request, native, input: { runner }, sample: { inputs } } = f;
  const generation = controller.delivery;
  const origin = generation && deliveryOrigin(controller.cwd, request, generation, runner);
  if (!generation || !origin) throw Error("missing delivery marker");
  const started = await f.pass();
  if (!started.ok || !("follow" in started) || started.value.kind !== "wait" || started.value.worker.state !== "owned") {
    throw Error("missing confirmed delivery");
  }
  const owned = started.value.worker;
  const { handle } = owned;
  const { cwd, launchKey } = handle.reservation;
  const turn = f.calls.find(call => call.method === "turn/start");
  if (!turn || turn.threadId !== handle.session.id) throw Error("wrong delivery thread");
  expect(turn.input[0].text).toContain("Do not execute the phase");
  expect(turn.input[0].text).toContain(launchKey);
  native.state.actions.push({ id: "msg", type: "userMessage", content: turn.input });
  native.state.status = "completed";
  native.state.report = launchKey;
  registry.live.snapshot.sessions = inputs.snapshot.sessions = [registry.row, runtimeSession(handle.session, { cwd, status: "idle" })];
  const delivery = unwrap(await readDelivery(handle, started.follow));
  expect(delivery).toMatchObject({ capacity: "hold", turn: { handle, report: launchKey } });
  expect((await started.follow("archive")).ok).toBeFalse();
  const file = stateDirIn(controller.common, "crew", "reservations.json");
  const saved = () => reservationDocument(readIfPresent(file) ?? "", controller.common);
  expect(saved()).toEqual([owned]);
  if (!origin.verified()) throw Error("delivery origin changed");

  // The simulated publication supplies its own crew report. The native receipt
  // stays byte-for-byte unchanged and cannot serve as an execution handoff.
  const published = await publishWorker(worker, handle, generation, runner);
  inputs.plans = planSourceOf({ kind: "read", live: true, view: published.view });
  const git = gitAt(cwd, runner);
  inputs.worktrees = unwrap(loadProtectedWorkspaces(git));
  const start = f.choice.assignment;
  const proof = workerPublication(controller, handle, start, generation, runner);
  if (!proof) throw Error("missing fixture publication");
  const base = crewWorkerReader(controller, request.spec, f.authority, f.world, proof);
  const calls: Parameters<WorkerControlPort["control"]>[0][] = [];
  let intent: ReturnType<typeof saved>;
  const archive: WorkerControlPort["control"] = async (call, signal) => {
    if (signal.aborted || call.action !== "archive" || !sameWorker(handle, call.handle)
      || !origin.current() || !proof.current()) return pending;
    calls.push(call);
    intent = saved();
    if (outcome === "continued") native.state.later = true;
    if (outcome === "ambiguous") return { ok: true, value: { ...call, id: "other", outcome: "acknowledged" } };
    return { ok: true, value: { ...call, outcome: "acknowledged" } };
  };
  const checks = cleanupChecks(base, { handoff: proof.handoff, archive }, handle, start, git);
  const ctx = { ...f.ctx, generation: registered.generation, refresh: workerAuthority(registered, checks.read) };
  const port: WorkerControlPort = {
    handle, control: archive,
    async observe(expected, signal) {
      const result = await observeWorker(expected, {
        handle, read: native.ports.request, processes: native.ports.evidence(handle).processes, closeOut: checks.closeOut(handle),
      }, signal, true);
      if (!result.ok || result.value.newestTurn !== handle.turn) return result;
      const read = result.value;
      if (!read.singleReply || !isDeepStrictEqual(read.singleReply, delivery.turn.singleReply) || read.actionCount !== 0
        || read.report !== launchKey || !read.completion || !origin.current()) return pending;
      return { ok: true, value: { ...read, completion: { ...read.completion, text: published.report } } };
    },
  };
  const refs = worker.git("ls-remote", "origin");
  if (outcome === "changed turn") f.ack.id = "different";
  const result = unwrap(await controlReservedWorker(ctx, owned, port, "archive"));
  if (outcome === "acknowledged") {
    expect(result).toMatchObject({ kind: "closed", capacity: "release", verdict: { report: published.report } });
    expect(readIfPresent(file)).toBeUndefined();
  } else {
    const state = outcome === "continued" ? "superseded" : outcome === "ambiguous" ? "control-outcome-unknown" : "owned";
    expect(result).toMatchObject({ capacity: "hold", worker: { state, handle } });
    expect(saved()).toMatchObject([{ state, handle }]);
  }
  expect(calls).toHaveLength(outcome === "changed turn" ? 0 : 1);
  if (calls[0]) expect(intent).toEqual([{ state: "archive-pending", handle, pending: { action: "archive", id: calls[0].id } }]);
  expect(f.calls.filter(call => call.method === "turn/start")).toHaveLength(1);
  expect(f.interrupts).toBeEmpty();
  expect(worker.git("ls-remote", "origin")).toBe(refs);
}
