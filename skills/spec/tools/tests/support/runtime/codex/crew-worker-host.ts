import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../../../core/result";
import { systemRunner, type Runner } from "../../../../core/run";
import { joinedPrCheckout } from "./joined-pr";
import type { HeldPrReader } from "../../../../launch/pr-inspection";
import { LOCAL_CODEX } from "../../../../hooks/codex-scope";
import { loadSettings } from "../../../../playbook/settings";
import { noPullRequests, type Delivery } from "./crew-delivery";
import type { Controller, CrewRequest } from "./crew-entry-control";
import { installedCrewRegistry, type InstalledMachine } from "./crew-registry";
import { pending, singleRun, workerCheckout, type CrewWorkerAuthority, type WorkerWorld } from "./crew-worker-read";
import type { DeliveryRead, DeliveryRpc } from "./delivery-archive-native";
import { readCodexInstallation } from "../../../../runtime/codex/installation";
import { connectPickup } from "../../../../runtime/codex/pickup-native";
import type { ProbeRpc } from "../../../../runtime/codex/probe-rpc";
import type { WorkerStartRpc } from "../../../../runtime/codex/worker-start-native";
import type { WorkerHistory } from "../../../../runtime/codex/worker-activity";
import type { WorkerTrialConnection } from "./worker-trial";

type Send = WorkerStartRpc["request"] & WorkerTrialConnection["observe"] & WorkerTrialConnection["interrupt"];

export function workerSender(rpc: ProbeRpc, controller: Controller, bound: () => boolean, delivery?: Delivery): Send {
  return async ({ method, ...params }, signal, accepted?: (frame: string) => void, current?: () => boolean) => {
    if (signal.aborted || !bound()) return pending;
    if (method === "thread/start" || method === "thread/name/set" || method === "turn/start" || method === "thread/resume") {
      if (!await controller.current() || (delivery && !delivery.verified()) || signal.aborted || !bound()) return pending;
    }
    if (current && !current()) return pending;
    const reply = await rpc.request(method, params, accepted);
    return !signal.aborted && bound() ? reply : pending;
  };
}

export type InstalledWorkerReader = (input: CrewRequest, delivery?: Delivery) => Promise<Result<{
  authority: CrewWorkerAuthority;
  controller: Controller;
  runner: Runner;
  runtime: NonNullable<CrewWorkerAuthority["runtime"]> & { socketPath: string };
  connect(observe?: Parameters<typeof connectPickup>[1], disconnected?: () => void): Promise<Result<WorkerTrialConnection & {
    start: WorkerStartRpc["request"]; deliveryRead: DeliveryRead; deliveryRpc: DeliveryRpc;
  }>>;
}>>;

export type InstalledWorkerSource = InstalledWorkerReader | { machine: InstalledMachine; read?: InstalledWorkerReader };

export async function installedWorkerHost(input: CrewRequest, delivery?: Delivery, source?: InstalledWorkerSource) {
  try {
    const request = structuredClone(input);
    const machine = typeof source === "object" ? source.machine : undefined;
    const read = typeof source === "function" ? source : source?.read;
    // Resolve participation before opening any native readers, including on restart.
    const registry = machine || !read ? await installedCrewRegistry(request, delivery?.catalog, machine) : undefined;
    if (registry && !registry.ok) return pending;
    if (!read) return pending;
    const host = await read(structuredClone(request), delivery);
    if (!host.ok) return pending;
    const { runtime, controller, runner, connect } = host.value;
    if (machine && (machine.cwd !== controller.cwd || machine.native.common !== controller.common || machine.runner !== runner
      || !isDeepStrictEqual(machine.native.own, controller.owner.session) || machine.native.holder.host !== controller.owner.machine
      || machine.native.holder.user !== controller.owner.user)) return pending;
    const authority = registry?.value ?? host.value.authority;
    if (!authority || !runtime?.cliVersion || !runtime.appServerVersion) return pending;
    return { ok: true, value: { request, authority: { ...authority, runtime }, controller, runner, connect } } as const;
  } catch { return pending; }
}

interface Connection {
  creator?: ProbeRpc;
  pr?: HeldPrReader;
  processReceipt?: WorkerTrialConnection["processReceipt"];
  controller: Controller;
  request: CrewRequest;
  choice: CrewRequest["choices"][number];
  delivery?: Delivery;
  endpoint: string;
  bound(): boolean;
  configured(): Promise<boolean>;
  readers: { read: WorkerWorld["board"] };
  runner?: Runner;
  executionShipInBrief?: true;
  observing?: true;
}

export function workerConnection({ creator, controller, request, choice, delivery, endpoint, bound, configured, readers,
  runner = systemRunner, executionShipInBrief, observing, pr, processReceipt }: Connection) {
  const { cwd, installation } = controller;
  const { root, revision } = installation;
  return async (observe?: Parameters<typeof connectPickup>[1], disconnected?: () => void) => {
    if (!await configured()) return pending;
    // JoinedCrew owns the launching socket until the controller exits.
    const connected = creator ? { ok: true, value: creator } as const : await connectPickup(endpoint, observe, disconnected);
    if (!connected.ok) return pending;
    const rpc = connected.value;
    const send = workerSender(rpc, controller, bound, delivery);
    const deliveryRead: DeliveryRead = async ({ method, ...params }, signal) => {
      if (!delivery || request.action !== "resume" || signal.aborted || !bound() || !delivery.verified()) return pending;
      const reply = await rpc.request(method, params);
      return !signal.aborted && bound() && delivery.verified() ? reply : pending;
    };
    const deliveryRpc: DeliveryRpc = async ({ method, ...params }, signal) => {
      if (!delivery || request.action !== "confirm-resume" || signal.aborted || !bound()) return pending;
      const reply = await rpc.request(method, params);
      return !signal.aborted && bound() ? reply : pending;
    };
    const world: WorkerWorld = {
      executionShipInBrief,
      run: () => singleRun(cwd, runner, request.spec),
      projectShip: () => loadSettings(cwd).pr.ship ?? null,
      async board() {
        if (delivery && (!bound() || !delivery.verified())) return pending;
        const read = await readers.read();
        if (delivery && (!read.ok || !request.spec || !noPullRequests(read.value, request.spec))) return pending;
        return read;
      },
      async checkout(inputs, publication) {
        const target = choice.target.kind === "babysit" && !publication && !delivery
          ? await joinedPrCheckout(choice, inputs, { controller, runner, pr, observing })
          : workerCheckout(cwd, runner, choice, installation, inputs, publication, observing ? "held" : undefined);
        if (!target || !bound()) return;
        const catalog = await readCodexInstallation({
          source: LOCAL_CODEX, cwd: choice.assignment.path, revision, skillPath: installation.skill,
        }, delivery?.catalog ?? { source: LOCAL_CODEX, request: (method, params) => rpc.request(method, params) });
        if (catalog.ok && catalog.value.root === root && bound()) return target;
      },
    };
    const history: WorkerHistory = async ({ method, ...params }, signal) => {
      if (!observing || signal.aborted || !bound()) return pending;
      const result = await rpc.request(method, params);
      return !signal.aborted && bound() ? result : pending;
    };
    const archiveThread = (threadId: string, signal: AbortSignal, current: () => boolean) =>
      observing && choice.target.kind === "execute" && !signal.aborted && bound() && current()
        ? rpc.request("thread/archive", { threadId }) : Promise.resolve(pending);
    return { ok: true, value: { history, archiveThread, processReceipt, start: send, observe: send, interrupt: send, deliveryRead, deliveryRpc, world, close: () => { if (!creator) rpc.close(); } } } as const;
  };
}
