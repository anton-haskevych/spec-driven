import { lstatSync, realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged } from "../../../../claims/atomic-file";
import { gitAt, gitCommonDir } from "../../../../core/git";
import type { Result } from "../../../../core/result";
import type { Runner } from "../../../../core/run";
import { reservationDocument } from "../../../../crew/reservations-document";
import { workerAuthority } from "../../../../crew/worker-authority";
import type { OwnedWorker, WorkerHandle } from "../../../../crew/worker-ownership";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { withWorkspaceLease, type VerifyLease } from "../../../../workspaces/coordination";
import { ownerOf } from "../../../../workspaces/owner";
import { sameSession, sameSource } from "../../../../runtime/identity";
import { noPullRequests, type Delivery } from "./crew-delivery";
import type { Controller, CrewRequest } from "./crew-entry-control";
import { crewWorkerReader, pending, type CrewWorkerAuthority, type WorkerWorld } from "./crew-worker-read";
import { deliveryArchiveNative, deliveryObservation, type DeliveryReceipt, type DeliveryRpc } from "./delivery-archive-native";
import { readEntry } from "../../../../runtime/codex/managed-entry-intent";
import { deliveryStart, restartHold } from "./worker-restart";
import { writerInstance } from "../../../../runtime/codex/writer-instance";

interface Host {
  runner: Runner;
  controller: Controller;
  authority: CrewWorkerAuthority;
  world: WorkerWorld;
  delivery: Pick<Delivery, "current" | "verified" | "binding">;
  rpc: DeliveryRpc;
}

export type Archived = { kind: "archived"; capacity: "release"; handle: WorkerHandle };

export async function observeCrewDelivery(input: CrewRequest, host: Host) {
  const result = await checkDelivery(input, "observe", host);
  return result.ok && result.value.kind === "delivered" ? { ok: true, value: result.value } as const : restartHold;
}

export async function archiveCrewDelivery(input: CrewRequest, received: DeliveryReceipt, host: Host) {
  if (received?.kind !== "delivered") return restartHold;
  const result = await checkDelivery(input, received, host);
  return result.ok && result.value.kind === "archived" ? { ok: true, value: result.value } as const : restartHold;
}

// The private delivery approval covers only the unchanged fixture. It never
// supplies a Crew report, handoff, process witness or phase completion.
async function checkDelivery(input: CrewRequest, received: DeliveryReceipt | "observe", host: Host) {
  try {
    const { controller, authority, runner, world, delivery, rpc } = host;
    const { cwd, common, owner, installation } = controller;
    const [request, receipt] = structuredClone([input, received] as const);
    const { spec } = request;
    const signal = AbortSignal.timeout(30_000);
    const bound = () => !signal.aborted && controller.delivery === delivery.binding && delivery.current();
    if (request.action !== "confirm-resume" || (receipt !== "observe" && receipt.capacity !== "hold")
      || !bound() || !delivery.verified()) return restartHold;

    const result = await withWorkspaceLease<DeliveryReceipt | Archived>(cwd, runner, async verify => {
      const dir = gitCommonDir(gitAt(cwd, runner));
      if (!dir.ok || realpathSync.native(dir.value) !== common) return pending;
      const start = deliveryStart(request, controller, authority.sharedMachineDir);
      if (!start) return pending;
      const { handle } = start;
      const { reservation, session } = handle;
      if (sameSession(session, owner.session) || !sameSource(session.source, LOCAL_CODEX)
        || reservation.machine !== owner.machine || reservation.user !== owner.user
        || reservation.revision !== installation.revision || reservation.run !== spec) return pending;
      const read = crewWorkerReader(controller, spec, authority, world);
      let archived = false;
      let approvalCurrent = () => false;
      const refresh = workerAuthority({
        repository: common, run: spec, spec, generation: reservation.generation, owner, runner: owner.user,
      }, read, sample => {
        const { inputs } = sample;
        approvalCurrent = () => start.matches(sample);
        if (!approvalCurrent() || !noPullRequests(inputs, spec) || sample.held.length) return pending;
        const live = inputs.snapshot.sessions.filter(s => sameSession(s.ref, session)
          || ownerOf(s.cwd, inputs.worktreePaths) === reservation.cwd);
        const [row] = live;
        if (archived ? live.length !== 0 : live.length !== 1 || !row || !sameSession(row.ref, session)
          || row.cwd !== reservation.cwd || row.status !== "idle" || row.attention || row.parent || row.continuation) return pending;
        return { ok: true, value: true };
      });

      return checkOwnedDelivery(request, receipt, {
        controller, rpc, start, signal, verify, bound, approvalCurrent: () => approvalCurrent(),
        async authorize(_, afterArchive) {
          archived = afterArchive;
          return delivery.verified() && (await refresh(verify)).ok && await controller.current() && delivery.verified();
        },
      });
    });
    return result.ok ? result : restartHold;
  } catch { return restartHold; }
}

interface DeliveryCheck {
  controller: Controller;
  rpc: DeliveryRpc;
  start: { file: string; instance: string[]; handle: WorkerHandle };
  signal: AbortSignal;
  verify: VerifyLease;
  bound(): boolean;
  approvalCurrent(): boolean;
  authorize(worker: OwnedWorker, archived: boolean): Promise<boolean>;
  history?: string;
}

// Both private trials hold the workspace lease. Each supplies its own existing
// controller and roster checks. Neither may substitute a different owned row.
export async function checkOwnedDelivery(request: CrewRequest, receipt: DeliveryReceipt | "observe",
  check: DeliveryCheck): Promise<Result<DeliveryReceipt | Archived>> {
  const { controller, rpc, start, signal, verify, bound, approvalCurrent, authorize, history } = check;
  const { common } = controller;
  const { file, handle } = start;
  if (receipt !== "observe" && !isDeepStrictEqual(handle, receipt.turn.handle)) return pending;
  let expected: OwnedWorker = { state: "owned", handle };
  // This trial admits exactly one reservation. Pin each file incarnation
  // across asynchronous reads and persist intent before the only RPC write.
  let instance = start.instance;
  let text: string | undefined = JSON.stringify({ schemaVersion: 1, workers: [expected] });
  const current = () => bound() && verify().ok && realpathSync.native(file) === file
    && isDeepStrictEqual(instance, writerInstance(file)) && readEntry(file) === text;
  const change = (worker?: OwnedWorker) => {
    const next = worker && JSON.stringify({ schemaVersion: 1, workers: [worker] });
    if (!current() || !approvalCurrent() || !text || (next && !reservationDocument(next, common))
      || lstatSync(file + "." + process.pid, { throwIfNoEntry: false }) || !changeIfUnchanged(file, text, next)) return false;
    text = next;
    if (worker) { expected = worker; instance = writerInstance(file); }
    return true;
  };
  const authorized = async (archived = false) => current() && await authorize(expected, archived) && current();
  if (!await authorized()) return pending;
  if (receipt === "observe") {
    const native = deliveryObservation(request, controller, handle, rpc, signal);
    const turn = await native.observe();
    const digest = turn && await native.history(false, turn);
    if (!turn || !digest || (history !== undefined && history !== digest) || !await authorized() || !approvalCurrent()) {
      if (native.continued()) change({ state: "superseded", handle });
      return pending;
    }
    return { ok: true, value: { kind: "delivered", capacity: "hold", turn } };
  }
  const native = deliveryArchiveNative(request, controller, receipt, rpc, signal, history);
  if (!await native.ready()) {
    if (native.continued()) change({ state: "superseded", handle });
    return pending;
  }
  const intent = { action: "archive", id: crypto.randomUUID() } as const;
  if (!change({ state: "archive-pending", handle, pending: intent })) return pending;
  if (!await authorized() || !await native.ready() || !current() || !approvalCurrent()) {
    if (native.continued()) change({ state: "superseded", handle, pending: intent });
    return pending;
  }
  const archived = await native.archive();
  // Archive history reads can outlast a roster change. Recheck the controller
  // and the empty worker checkout before removing the intent.
  if (!archived || !await authorized(true) || !await native.confirmed() || !await authorized(true)) {
    change({ state: native.continued() ? "superseded" : "control-outcome-unknown", handle, pending: intent });
    return pending;
  }
  if (!change()) return pending;
  return { ok: true, value: { kind: "archived", capacity: "release", handle } } as const;
}
