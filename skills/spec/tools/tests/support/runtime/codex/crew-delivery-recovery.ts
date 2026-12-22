import { lstatSync, realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { acquireClaimLock, changeIfUnchanged } from "../../../../claims/atomic-file";
import { gitAt, gitCommonDir, stateDirIn } from "../../../../core/git";
import type { Runner } from "../../../../core/run";
import { managedWorldCovered } from "../../crew/managed-world";
import { reservationDocument, reservationOf, type ReservedWorker } from "../../../../crew/reservations-document";
import { workerAuthority } from "../../../../crew/worker-authority";
import type { WorkerHandle } from "../../../../crew/worker-ownership";
import { reconcileLaunch } from "../../crew/launch-proof";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { launchTitle } from "../../../../launch/title";
import { withWorkspaceLease } from "../../../../workspaces/coordination";
import { ownerOf } from "../../../../workspaces/owner";
import { sameSession, sameSource } from "../../../../runtime/identity";
import { noPullRequests } from "./crew-delivery";
import { acceptedDelivery, deliveryIntent } from "./crew-delivery-receipt";
import { policy, type Controller, type CrewEntryPorts, type CrewRequest } from "./crew-entry-control";
import { pending } from "./crew-worker-read";
import { deliveryObservation, deliveryTurn, type DeliveryRead } from "./delivery-archive-native";
import { readEntry } from "../../../../runtime/codex/managed-entry-intent";
import { writerInstance } from "../../../../runtime/codex/writer-instance";

type Recovery =
  | { kind: "reconcile"; capacity: "hold"; attempts: []; remaining: ReservedWorker[] }
  | { kind: "reconciled"; capacity: "release"; attempts: []; remaining: []; handle: WorkerHandle };

export async function recoverCrewDelivery(request: CrewRequest, worker: ReservedWorker, controller: Controller,
  runner: Runner, { read, sharedMachineDir }: CrewEntryPorts, rpc: DeliveryRead) {
  if (worker.state !== "owned" && worker.state !== "outcome-unknown") return;
  const reservation = reservationOf(worker);
  const session = "handle" in worker ? worker.handle.session : worker.session;
  const { cwd, generation, run, repository, target } = reservation;
  const { owner, delivery, peerBinding } = controller;
  const installation = structuredClone(controller.installation);
  const { spec } = request;
  const [choice] = request.choices;
  if (!delivery || !peerBinding || request.action !== "resume" || (request.mode ?? "hold") !== "hold"
    || request.choices.length !== 1 || choice?.host !== "codex" || choice.hold !== false || choice.number !== undefined
    || !session || !sameSource(session.source, LOCAL_CODEX)
    || !sameSource(installation.source, LOCAL_CODEX) || !sameSource(owner.session.source, LOCAL_CODEX)
    || sameSession(session, owner.session) || reservation.machine !== owner.machine || reservation.user !== owner.user
    || reservation.revision !== installation.revision || repository !== controller.common || run !== spec
    || target.kind !== "execute" || !isDeepStrictEqual(target, choice.target) || cwd !== choice.assignment.path) return;

  const signal = AbortSignal.timeout(30_000);
  const file = stateDirIn(repository, "crew", "reservations.json");
  const text = readEntry(file);
  if (!text || !isDeepStrictEqual(reservationDocument(text, repository), [worker])) return;
  const instance = writerInstance(file);
  const current = () => !signal.aborted && delivery === controller.delivery && peerBinding === controller.peerBinding
    && isDeepStrictEqual(installation, controller.installation)
    && realpathSync.native(file) === file && isDeepStrictEqual(instance, writerInstance(file))
    && !lstatSync(file + "." + process.pid, { throwIfNoEntry: false }) && readEntry(file) === text;
  const expected = { repository, run, generation, spec, owner, runner: owner.user };
  let pin: ReturnType<typeof policy>;
  const refresh = workerAuthority(expected, read, sample => {
    const { inputs, registry, checkouts } = sample;
    const { record } = inputs.plans;
    const live = inputs.snapshot.sessions.filter(s => sameSession(s.ref, session) || ownerOf(s.cwd, inputs.worktreePaths) === cwd);
    const [row] = live;
    if (!managedWorldCovered(sample) || !registry?.identity || record.kind !== "read" || record.view.tip.kind !== "at"
      || registry.tip !== record.view.tip.sha || !noPullRequests(inputs, spec) || sample.held.length
      || inputs.documents.length || inputs.remoteDocuments?.length || inputs.claimedWorktreePaths.size
      || checkouts.length !== 1 || !checkouts[0]?.clean || !isDeepStrictEqual(checkouts[0].assignment, choice.assignment)
      || (worker.state === "owned" ? live.length !== 0 : live.length !== 1 || !row || !sameSession(row.ref, session)
        || row.cwd !== cwd || row.status !== "idle" || row.attention || row.parent || row.continuation
        || row.name !== launchTitle(spec, "execute", target.id))) return pending;
    const fresh = policy(sample, request);
    pin ??= fresh;
    return pin && isDeepStrictEqual(pin, fresh) ? { ok: true, value: true } : pending;
  });
  const result = await withWorkspaceLease<Recovery>(controller.cwd, runner, async verify => {
    const common = gitCommonDir(gitAt(controller.cwd, runner));
    const valid = () => verify().ok && current();
    const authorized = async () => valid() && (await refresh(verify)).ok && await controller.current() && valid();
    if (!common.ok || realpathSync.native(common.value) !== repository || !await authorized() || !pin) return pending;
    const save = (next: ReservedWorker) => {
      const updated = JSON.stringify({ schemaVersion: 1, workers: [next] });
      return !!reservationDocument(updated, repository) && valid() && changeIfUnchanged(file, text, updated);
    };

    if (worker.state === "owned") {
      const { handle } = worker;
      const receipt = acceptedDelivery(controller, request, sharedMachineDir, pin, handle, instance);
      if (!receipt) return pending;
      const native = deliveryObservation(request, controller, handle, rpc, signal);
      const archived = async () => await native.confirmed(receipt) === receipt.history;
      const first = await archived();
      if (!receipt.current() || !await authorized()) return pending;
      const confirmed = first && await archived();
      if (!await authorized() || !receipt.current()) return pending;
      if (native.continued()) {
        const superseded = { state: "superseded", handle } as const;
        if (!save(superseded)) return pending;
        return { ok: true, value: { kind: "reconcile", capacity: "hold", attempts: [], remaining: [superseded] } };
      }
      if (!confirmed) return pending;
      const lock = acquireClaimLock(file, text);
      if (!lock) return pending;
      try {
        if (!valid() || !lock.current() || !receipt.consume() || !lock.change()) return pending;
      } finally { lock.release(); }
      return { ok: true, value: { kind: "reconciled", capacity: "release", handle, attempts: [], remaining: [] } };
    }

    const accept = deliveryIntent(controller, request, sharedMachineDir, pin, worker, instance);
    const turn = await deliveryTurn(session.id, rpc, signal);
    if (!turn || !valid()) return pending;
    const handle = { reservation, session, turn };
    const native = deliveryObservation(request, controller, handle, rpc, signal);
    const observed = await native.observe();
    if (!observed?.singleReply || !await authorized()) return pending;
    const history = await native.history(false, observed);
    if (!history || !await controller.current() || !valid()) return pending;
    const decision = reconcileLaunch(worker, { kind: "created", ...handle });
    if (decision.capacity !== "hold" || decision.worker.state !== "owned" || !save(decision.worker)) return pending;
    accept?.(handle, writerInstance(file), observed.singleReply, history);
    return { ok: true, value: { kind: "reconcile", capacity: "hold", attempts: [], remaining: [decision.worker] } };
  });
  return result.ok ? result.value : undefined;
}
