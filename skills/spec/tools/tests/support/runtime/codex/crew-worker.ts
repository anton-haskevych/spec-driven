import type { Result } from "../../../../core/result";
import { systemAsyncRunner, type Runner } from "../../../../core/run";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { SPEC_NAME } from "../../../../launch/title";
import { withWorkspaceLease } from "../../../../workspaces/coordination";
import { openDelivery, readDelivery, type Delivery } from "./crew-delivery";
import { archiveCrewDelivery, observeCrewDelivery } from "./crew-delivery-archive";
import { recoverCrewDelivery } from "./crew-delivery-recovery";
import { runCrewEntry, type CrewEntryPorts, type CrewRequest } from "./crew-entry";
import { controlCrew, type Controller } from "./crew-entry-control";
import { installedWorkerHost, type InstalledWorkerSource } from "./crew-worker-host";
import { crewWorkerReader, pending, type CrewWorkerAuthority, type WorkerWorld } from "./crew-worker-read";
import type { DeliveryRead, DeliveryReceipt } from "./delivery-archive-native";
import { connectPickup } from "../../../../runtime/codex/pickup-native";
import { decisionReader, type DecisionReader } from "./worker-decision";
import { runWorkerLifecycle } from "./worker-lifecycle";
import { prepareWorkerProof, type WorkerProof } from "./worker-proof";
import { delegationSupport } from "./worker-qualification";
import { observeRestartedWorker, recordWorkerStart, restartHold } from "./worker-restart";
import { pendingEvidence, workerTrial, type WorkerTrialConnection } from "./worker-trial";

interface Host extends DecisionReader {
  runner: Runner;
  controller: Controller;
  world: WorkerWorld;
  ask: typeof runCrewEntry;
  start: CrewEntryPorts["codex"]["request"];
  observe: WorkerTrialConnection["observe"];
  deliveryRead?: DeliveryRead;
  deliveryAction?: "reconcile";
  reconnect(): Promise<Result<WorkerTrialConnection>>;
}

function supportedChoice({ spec, choices, mode, action }: CrewRequest, controller: Controller) {
  const [choice] = choices;
  if ((spec === null ? !controller.admissionCurrent || !!controller.delivery : !SPEC_NAME.test(spec))
    || choices.length !== 1 || choice?.host !== "codex" || (spec !== null && choice.target.spec !== spec)) return false;
  return choice.target.kind === "execute" || (choice.target.kind === "babysit" && !!spec && !!controller.admissionCurrent
    && !controller.delivery && !!choice.number && (choice.hold ? mode !== "auto" : action === "run" && !!controller.enrolled && !mode));
}

export async function crewWorkerPass(input: CrewRequest, authority: CrewWorkerAuthority, host: Host) {
  const request = structuredClone(input);
  const { controller, runner, world } = host;
  const { spec, choices, action } = request;
  const reconcile = host.deliveryAction === "reconcile";
  if (host.deliveryAction !== undefined && (!reconcile || action !== "resume" || !controller.delivery || !host.deliveryRead))
    return restartHold;
  if (!choices[0] || !supportedChoice(request, controller)) return restartHold;
  const { sharedMachineDir, delegation, runtime } = authority;
  const read = crewWorkerReader(controller, spec, authority, world);
  const ports: CrewEntryPorts = {
    sharedMachineDir, read, delivery: controller.delivery,
    codex: { source: LOCAL_CODEX, request: host.start, delegation: delegation && delegationSupport(delegation, runtime) },
    resumePaused: async () => pending, launch: async () => undefined,
  };
  if (action === "resume") {
    const result = await host.ask(request, ports);
    if (!result.ok) return { ...result, capacity: "hold" } as const;
    const held = result.value;
    if (!controller.delivery || !host.deliveryRead || held.kind !== "reconcile" || !("capacity" in held))
      return reconcile ? restartHold : result;
    const [worker] = held.remaining;
    if (held.remaining.length !== 1 || worker?.state !== (reconcile ? "owned" : "outcome-unknown")) return result;
    const recovered = await recoverCrewDelivery(request, worker, controller, runner, ports, host.deliveryRead)
      .catch(() => undefined);
    return recovered ? { ok: true, value: recovered } as const : result;
  }
  // Confirming through both entry points would consume the single-use approval twice.
  if (action !== "confirm-resume" && action !== "run") return restartHold;
  const projectDir = controller.cwd;
  const initial = await withWorkspaceLease(projectDir, runner, async verify => {
    const fresh = await read(crypto.randomUUID(), verify);
    return fresh.ok ? { ok: true, value: structuredClone(fresh.value.current) } : fresh;
  });
  if (!initial.ok) return { ...initial, capacity: "hold" } as const;
  const context = { projectDir, runner, expected: initial.value, sharedMachineDir };
  const result = await runWorkerLifecycle(context, controller, {
    source: LOCAL_CODEX, request: host.observe, evidence: pendingEvidence, ...decisionReader(host),
  }, { kind: "start", request, ports });
  if (!result.ok) return { ...result, capacity: "hold" } as const;
  if (result.value.capacity !== "hold") return restartHold;
  if (result.value.worker.state === "owned" && (request.mode ?? "hold") === "hold") {
    const recorded = await recordWorkerStart(request, controller, runner, ports, result.value.worker.handle);
    if (!recorded.ok) return restartHold;
  }
  const follow = workerTrial(context, controller, authority, result.value.worker.handle, choices[0].assignment, host.reconnect);
  return { ...result, follow };
}

export async function runInstalledCrewWorker(input: CrewRequest, read?: InstalledWorkerSource) {
  if (input.mode !== undefined && input.mode !== "hold") return restartHold;
  return installedPass(input, async pass => pass, { read });
}

async function installedPass<T>(input: CrewRequest,
  finish: (pass: Awaited<ReturnType<typeof crewWorkerPass>>) => Promise<T>,
  { delivery, deliveryAction, read }: { delivery?: Delivery; deliveryAction?: "reconcile"; read?: InstalledWorkerSource }) {
  try {
    const host = await installedWorkerHost(input, delivery, read);
    if (!host.ok) return pending;
    const { request, authority, controller, runner, connect } = host.value;
    const opened = await connect();
    if (!opened.ok) return pending;
    try {
      const pass = await crewWorkerPass(request, authority, {
        ...opened.value, controller, runner, reconnect: connect, deliveryAction,
        ask: (request, ports) => !delivery && read ? controlCrew(request, ports, controller, runner) : runCrewEntry(request, ports,
          delivery && { codex: delivery.catalog, claude: systemAsyncRunner }),
      });
      return await finish(pass);
    } finally { opened.value.close(); }
  } catch { return pending; }
}

export async function runInstalledCrewDelivery(input: CrewRequest, writerGeneration: string, action?: "reconcile") {
  try {
    const request = structuredClone(input);
    if (action !== undefined && (action !== "reconcile" || request.action !== "resume")) return restartHold;
    const delivery = await openDelivery(request, writerGeneration);
    if (!delivery) return restartHold;
    try {
      const outcome = await installedPass(request, async pass => {
        if (!pass.ok || !delivery.current()) return pending;
        if (pass.value.kind === "reconciled") return { ok: true, value: pass.value } as const;
        if (pass.value.kind === "question") return { ok: true, value: pass.value } as const;
        if (pass.value.kind === "reconcile" && "capacity" in pass.value && pass.value.capacity === "hold" && delivery.verified()) {
          return { ok: true, value: pass.value } as const;
        }
        if (!("follow" in pass) || pass.value.capacity !== "hold" || pass.value.worker.state !== "owned") return pending;
        const result = await readDelivery(pass.value.worker.handle, pass.follow);
        return delivery.current() && delivery.verified() ? result : pending;
      }, { delivery, deliveryAction: action });
      return outcome.ok ? outcome : restartHold;
    } finally { delivery.close(); }
  } catch { return restartHold; }
}

export function observeInstalledCrewDelivery(input: CrewRequest, writerGeneration: string) {
  return deliveryFollowUp(input, writerGeneration, observeCrewDelivery);
}

export async function archiveInstalledCrewDelivery(input: CrewRequest, writerGeneration: string, received: DeliveryReceipt) {
  try {
    const receipt = structuredClone(received);
    return deliveryFollowUp(input, writerGeneration, (request, host) => archiveCrewDelivery(request, receipt, host));
  } catch { return restartHold; }
}

// Separate follow-up in the same confirmed controller turn. Never call
// installedPass here: recovery cannot consume approval or dispatch.
async function deliveryFollowUp<T>(input: CrewRequest, writerGeneration: string,
  check: (request: CrewRequest, host: Parameters<typeof observeCrewDelivery>[1]) => Promise<T>) {
  try {
    const request = structuredClone(input);
    if (request.action !== "confirm-resume") return restartHold;
    const delivery = await openDelivery(request, writerGeneration);
    if (!delivery) return restartHold;
    try {
      const host = await installedWorkerHost(request, delivery);
      if (!host.ok) return restartHold;
      const opened = await host.value.connect();
      if (!opened.ok) return restartHold;
      try {
        const { world, deliveryRpc } = opened.value;
        return await check(request, { ...host.value, world, delivery, rpc: deliveryRpc });
      } finally { opened.value.close(); }
    } finally { delivery.close(); }
  } catch { return restartHold; }
}

export async function observeInstalledCrewWorker(input: CrewRequest, writerGeneration?: string, read?: InstalledWorkerSource) {
  if (input.action !== "confirm-resume" && input.action !== "run") return restartHold;
  const host = await installedWorkerHost(input, undefined, read);
  if (!host.ok) return restartHold;
  const { request, authority, controller, runner, connect } = host.value;
  const opened = await connect();
  if (!opened.ok) return restartHold;
  try {
    const { world, observe } = opened.value;
    return await observeRestartedWorker(request, authority, { world, observe, controller, runner, writerGeneration, processes: opened.value.processReceipt });
  } finally { opened.value.close(); }
}

// Private local QA. Only the original, approved pass can supply the handle.
// Return one observation, never a new control, approval or cleanup capability.
interface ProofHost {
  request: CrewRequest;
  authority: CrewWorkerAuthority;
  controller: Controller;
  runner: Runner;
  connect(observe?: Parameters<typeof connectPickup>[1], disconnected?: () => void):
    Promise<Result<Pick<Host, "start" | "world" | "observe"> & Pick<WorkerTrialConnection, "interrupt" | "close">>>;
}

export async function proveCrewWorker({ request, authority, controller, runner, connect }: ProofHost, trial: WorkerProof) {
  try {
    if (request.action !== "confirm-resume" || (request.mode !== undefined && request.mode !== "hold")
      || request.choices[0]?.assignment.base.url !== controller.originUrl) return pending;
    const proof = prepareWorkerProof(controller.originUrl, trial, runner);
    if (!proof) return pending;
    const opened = await connect(proof.observe, proof.disconnected);
    if (!opened.ok) return pending;
    const connection = opened.value;
    try {
      let processReceipt: WorkerTrialConnection["processReceipt"];
      const result = await crewWorkerPass(request, authority, {
        runner, world: connection.world, observe: connection.observe, ask: runCrewEntry,
        controller: { ...controller, current: async () => proof.current() && await controller.current() && proof.current() },
        start(call, signal, accepted, current) {
          if (!proof.current() || (call.method === "turn/start" && !proof.arm(call.threadId))) return Promise.resolve(pending);
          return connection.start(call, signal, accepted, current);
        },
        async reconnect() {
          if (!processReceipt || !proof.complete()) return pending;
          const next = await connect();
          if (!next.ok) return pending;
          const { world, observe, interrupt, close } = next.value;
          return { ok: true, value: { world, observe, interrupt, close, processReceipt } };
        },
      });
      if (!result.ok || !("follow" in result) || result.value.kind !== "wait"
        || result.value.worker.state !== "owned" || !await controller.current()) return pending;
      processReceipt = await proof.collect(result.value.worker.handle);
      if (!processReceipt || !proof.complete()) return pending;
      // The final answer can lag the command event. Only a fresh terminal
      // read can check the independent item history and terminal inventory.
      for (let attempt = 0; attempt < 3 && proof.complete(); attempt++) {
        const observed = await result.follow("observe");
        if (!observed.ok || !proof.complete()) return pending;
        if (observed.value.kind !== "wait") return observed;
        await Bun.sleep(250);
      }
      return pending;
    } finally { connection.close(); }
  } catch { return pending; }
}

export async function runInstalledWorkerProof(input: CrewRequest, trial: WorkerProof) {
  if (input.action !== "confirm-resume" || (input.mode !== undefined && input.mode !== "hold")) return pending;
  const host = await installedWorkerHost(input);
  return host.ok ? proveCrewWorker(host.value, trial) : pending;
}
