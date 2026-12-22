import { gitAt } from "../../../../core/git";
import type { Result } from "../../../../core/result";
import type { ManagedTickContext } from "../../crew/managed-tick";
import type { WorkerHandle } from "../../../../crew/worker-ownership";
import type { WorkerObservation } from "../../../../crew/worker-observation";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import type { ManagedTarget } from "../../../../trees/managed-state";
import type { Controller } from "./crew-entry-control";
import { crewWorkerReader, pending, type CrewWorkerAuthority, type WorkerWorld } from "./crew-worker-read";
import { cleanupChecks, type WorkerCleanup } from "./worker-cleanup";
import { pinWorkerControl } from "./worker-dispatch";
import { runWorkerLifecycle } from "./worker-lifecycle";
import { WorkerProcessReceipt } from "./worker-processes";
import { workerPublication } from "./worker-publication";
import type { WorkerReconnectPorts, WorkerTrial } from "./worker-reconnect";

export interface WorkerTrialConnection {
  world: WorkerWorld;
  observe: WorkerReconnectPorts["request"];
  terminate?: WorkerTrial["terminate"];
  interrupt: NonNullable<WorkerTrial["interrupt"]>;
  processReceipt?: WorkerProcessReceipt;
  groups?: WorkerCleanup["groups"];
  history?: import("../../../../runtime/codex/worker-activity").WorkerHistory;
  beforeRemoval?: WorkerTrial["beforeRemoval"];
  archived?: WorkerTrial["archived"];
  cleanup?: WorkerCleanup | (Pick<WorkerCleanup, "archive"> & { writerGeneration: string; joined?: true });
  close(): void;
}

// The installed trial has no independent process or publication witness. Even a
// verified final answer cannot authorize archive, release or another launch.
export const pendingEvidence: WorkerReconnectPorts["evidence"] = () => ({
  processes: async () => pending, closeOut: async () => pending,
});

export function workerTrial(
  context: ManagedTickContext, controller: Controller, authority: CrewWorkerAuthority,
  launched: WorkerHandle, assignment: ManagedTarget, reconnect: () => Promise<Result<WorkerTrialConnection>>,
) {
  const handle = structuredClone(launched);
  const start = structuredClone(assignment);
  const proof = pinWorkerControl(controller, context.expected, handle);
  const state: FollowState = { context, controller, authority, handle, start, proof };
  let inFlight = false;
  return async (action: "observe" | "interrupt" | "archive") => {
    if (inFlight) return pending;
    inFlight = true;
    try {
      if ((action !== "observe" && action !== "interrupt" && action !== "archive") || !await controller.current()) return pending;
      const opened = await reconnect();
      if (!opened.ok) return pending;
      const connection = opened.value;
      try {
        return await follow(state, connection, action);
      } finally { connection.close(); }
    } catch { return pending; }
    finally { inFlight = false; }
  };
}

interface FollowState {
  context: ManagedTickContext;
  controller: Controller;
  authority: CrewWorkerAuthority;
  handle: WorkerHandle;
  start: ManagedTarget;
  proof: WorkerTrial["proof"];
  captured?: WorkerProcessReceipt;
  archivedHead?: string;
  attempted?: WorkerTrial["attempted"];
  receipt?: WorkerObservation["control"];
  termination?: WorkerTrial["termination"];
}

function publicationChecks(state: FollowState, supplied: WorkerTrialConnection["cleanup"]) {
  if (!supplied || !("writerGeneration" in supplied)) return { cleanup: supplied };
  const { controller, handle, start, context } = state;
  const writer = supplied.joined ? { generation: supplied.writerGeneration, joined: true as const } : supplied.writerGeneration;
  const publication = workerPublication(controller, handle, start, writer, context.runner);
  if (!publication || (supplied.joined && (!state.proof || !publication.follows(state.proof.tip)))) return {};
  const { current, handoff } = publication;
  const cleanup: WorkerCleanup = {
    handoff, footer: publication.footer, specBranch: publication.specBranch,
    archive: async (request, signal, fence) => current() && !signal.aborted && fence ? supplied.archive(request, signal, {
      refresh: fence.refresh, stillReserved: () => current() && fence.stillReserved(),
    }) : pending,
  };
  return { publication, cleanup };
}

async function follow(state: FollowState, connection: WorkerTrialConnection, action: "observe" | "interrupt" | "archive") {
  const { context, controller, authority, handle, start, proof, attempted, receipt } = state;
  state.captured ??= connection.processReceipt;
  const processes = state.captured === connection.processReceipt ? state.captured : undefined;
  const { publication, cleanup } = publicationChecks(state, connection.cleanup);
  if (action === "archive" && !cleanup) return pending;
  const base = crewWorkerReader(controller, context.expected.spec, authority, connection.world,
    publication?.footer ? { restart: publication } : publication);
  const git = gitAt(handle.reservation.cwd, context.runner);
  const groups = action === "archive" && publication?.footer ? connection.groups : undefined;
  const checks = cleanup && cleanupChecks(base, { ...cleanup, groups }, handle, start, git, state.archivedHead);
  const version = proof && connection.world.run()?.version;
  const trial: WorkerTrial = { attempted, proof: proof && {
    ...proof, current: () => !!version && connection.world.run()?.version === version && proof.current(),
  } };
  if (action === "interrupt") {
    trial.interrupt = connection.interrupt;
    trial.terminate = connection.terminate;
    trial.processes = processes;
  }
  if (action === "archive") {
    trial.archive = cleanup?.archive;
    trial.archived = connection.archived;
    trial.beforeRemoval = connection.beforeRemoval;
  }
  const result = await runWorkerLifecycle(context, controller, {
    source: LOCAL_CODEX, request: connection.observe,
    evidence: saved => ({
      processes: async (signal, actions, activity) => {
        if (!groups) return WorkerProcessReceipt.check(processes, saved, signal, actions, activity);
        const covered = activity === "completed" && connection.history && await groups.inspect(actions, connection.history, signal);
        return covered && covered !== "present" ? { ok: true, value: { handle: saved, foreground: "clear", descendants: "clear" } } : pending;
      },
      closeOut: checks?.closeOut(saved) ?? (async () => pending),
    }),
  }, { kind: "reconnect", handle, ports: { read: checks?.read ?? base }, receipt, trial });
  state.attempted = trial.attempted;
  state.termination ??= trial.termination;
  if (trial.superseded || state.termination === "unknown") state.receipt = undefined;
  else if (trial.receipt) {
    if (trial.receipt.action === "archive") state.archivedHead = checks?.head();
    if (trial.receipt.action === "interrupt" || state.archivedHead) state.receipt = structuredClone(trial.receipt);
  }
  if (!result.ok) return result;
  return { ...result, turn: trial.turn, termination: state.termination,
    ...(publication?.footer && { archiveReceipt: trial.receipt }) };
}
