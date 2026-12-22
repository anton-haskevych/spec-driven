import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../../../core/result";
import type { ManagedTickContext } from "../../crew/managed-tick";
import { sameWorker, type StartingWorker, type WorkerHandle } from "../../../../crew/worker-ownership";
import type { WorkerObservation } from "../../../../crew/worker-observation";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { sameSource } from "../../../../runtime/identity";
import { controlCrew, type Controller, type CrewEntryPorts, type CrewRequest } from "./crew-entry-control";
import { decisionRoute, type DecisionReader, type RoutedObservation } from "./worker-decision";
import { recordingStart } from "./worker-dispatch";
import { reconnectCodexWorker, type WorkerReconnectPorts, type WorkerTrial } from "./worker-reconnect";

type Step =
  | { kind: "start"; ports: CrewEntryPorts; request: CrewRequest }
  | { kind: "recover"; ports: Pick<CrewEntryPorts, "read">; partial: StartingWorker }
  | { kind: "reconnect"; ports: Pick<CrewEntryPorts, "read">; handle: WorkerHandle;
      receipt?: WorkerObservation["control"]; trial?: WorkerTrial };

const uncertain = { ok: false, reason: "Worker lifecycle unverified. Preserve reservations and reconcile before retrying." } as const;

async function start(
  ctx: ManagedTickContext, controller: Controller, step: Extract<Step, { kind: "start" }>, read: CrewEntryPorts["read"],
): Promise<Result<WorkerHandle>> {
  const request = structuredClone(step.request);
  const [choice] = request.choices;
  if ((request.action !== "confirm-resume" && request.action !== "run") || request.spec !== ctx.expected.spec || request.choices.length !== 1
    || choice?.host !== "codex" || step.ports.sharedMachineDir !== ctx.sharedMachineDir
    || !sameSource(step.ports.codex.source, LOCAL_CODEX)) return uncertain;

  // A successful reply still needs to match the turn checked before scheduler readback.
  const codex = choice.target.kind === "execute" || ctx.expected.capacityScope
    ? recordingStart(controller, ctx.expected, step.ports.codex) : step.ports.codex;
  let verifiedTurn: { threadId: string; turnId: string } | undefined;
  const scheduled = await controlCrew(request, {
    ...step.ports, read,
    codex: {
      get source() { return codex.source; },
      cancel: codex.cancel,
      delegation: codex.delegation,
      prepareDispatch: codex.prepareDispatch?.bind(codex),
      request(call, signal) {
        if (call.method === "thread/items/list") verifiedTurn = { threadId: call.threadId, turnId: call.turnId };
        return codex.request(call, signal);
      },
    },
  }, controller, ctx.runner);
  if (!scheduled.ok) return scheduled;
  const result = scheduled.value;
  if (result.kind === "question" || result.attempts.length !== 1) return uncertain;
  const [attempt] = result.attempts;
  if (result.kind === "blocked" && attempt?.state === "refused") return { ok: false, reason: attempt.reason };
  if (result.kind === "reconcile" && attempt?.state === "unconfirmed"
    && result.remaining.some(w => w.state === "outcome-unknown"
      && isDeepStrictEqual(w.reservation, attempt.reservation) && isDeepStrictEqual(w.session, attempt.partialSession))) {
    return { ok: false, reason: attempt.reason };
  }
  if (result.kind !== "scheduled" || attempt?.state !== "owned") return uncertain;
  const worker = result.remaining.find(w => w.state === "owned" && isDeepStrictEqual(w.handle.reservation, attempt.reservation));
  if (worker?.state !== "owned" || verifiedTurn?.threadId !== worker.handle.session.id || verifiedTurn.turnId !== worker.handle.turn) return uncertain;
  return { ok: true, value: worker.handle };
}

type Native = Omit<WorkerReconnectPorts, "read"> & DecisionReader;

async function recover(ctx: ManagedTickContext, native: Native, partial: StartingWorker,
  read: CrewEntryPorts["read"]): Promise<Result<RoutedObservation>> {
  if (!partial.session || !native.dispatches?.length) return uncertain;
  const result = await reconnectCodexWorker(ctx, partial.reservation, {
    read, get source() { return native.source; }, cancel: native.cancel, recovering: true,
    get dispatches() { return native.dispatches; },
    evidence: saved => native.evidence(saved),
    request: (call, signal) => call.method === "thread/resume" ? Promise.resolve(uncertain) : native.request(call, signal),
  });
  if (!result.ok || result.value.kind === "control" || result.value.capacity !== "hold"
    || result.value.worker.state !== "owned" || !isDeepStrictEqual(result.value.worker.handle.session, partial.session)) return uncertain;
  return { ok: true, value: result.value };
}

export async function runWorkerLifecycle(
  context: ManagedTickContext, controller: Controller, native: Native, step: Step,
): Promise<Result<RoutedObservation>> {
  try {
    const expected = structuredClone(context.expected);
    const ctx = { ...context, expected };
    if ((expected.spec === null && !controller.admissionCurrent) || controller.common !== expected.repository || controller.cwd !== ctx.projectDir
      || !isDeepStrictEqual(controller.owner, expected.owner) || !sameSource(expected.owner.session.source, LOCAL_CODEX)
      || !sameSource(native.source, LOCAL_CODEX) || native.cancel?.aborted) return uncertain;
    let mismatch = false;
    const read: CrewEntryPorts["read"] = async (...args) => {
      if (mismatch || native.cancel?.aborted || !sameSource(native.source, LOCAL_CODEX)) return uncertain;
      const sample = await step.ports.read(...args);
      if (!sample.ok) return sample;
      const { controllers, current, run, inputs, installations } = sample.value;
      if (!isDeepStrictEqual(current, expected) || !isDeepStrictEqual(controllers, [expected])
        || run.state !== sample.value.state || (run.state !== "running" && run.state !== "paused")
        || run.overseer !== undefined || (run.spec ?? null) !== expected.spec || run.runner !== expected.runner
        || inputs.currentPath !== ctx.projectDir || !await controller.current()
        || !isDeepStrictEqual(installations.filter(i => sameSource(i.source, LOCAL_CODEX)), [controller.installation])) return uncertain;
      return sample;
    };
    if (step.kind === "recover") return await recover(ctx, native, step.partial, read);
    const owned = step.kind === "start" ? await start(ctx, controller, step, read)
      : { ok: true, value: structuredClone(step.handle) } as const;
    if (!owned.ok) return owned;
    const handle = owned.value;
    const route = decisionRoute(native, handle);
    const { receipt, trial } = step.kind === "reconnect" ? step : {};
    const result = await reconnectCodexWorker(ctx, handle.reservation, {
      read, cancel: native.cancel,
      get source() { return native.source; },
      request: (call, signal) => native.request(call, signal),
      evidence(saved) {
        // This is the first callback with the stored handle inside the observation lease.
        if (!sameWorker(handle, saved)) {
          mismatch = true;
          throw Error("worker handle changed");
        }
        return native.evidence(saved);
      },
    }, receipt, trial);
    if (!result.ok) return result;
    const decision = result.value;
    if (decision.kind === "control" || (decision.capacity === "hold" && !sameWorker(handle, decision.worker.handle))) return uncertain;
    return { ok: true, value: route(decision) };
  } catch { return uncertain; }
}
