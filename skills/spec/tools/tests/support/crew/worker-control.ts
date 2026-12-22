import { isDeepStrictEqual } from "node:util";
import type { Result } from "../../../core/result";
import type { CheckHeldPr } from "./held-pr-close-out";
import { sampleReservedWorker, type SimulatedContext } from "./simulated-reservations";
import { sameWorker, type OwnedWorker, type WorkerControl, type WorkerHandle } from "../../../crew/worker-ownership";
import { reconcileWorker, type WorkerDecision } from "./worker-reconcile";
import type { WorkerObservation } from "../../../crew/worker-observation";

type ControlRequest = Extract<WorkerDecision, { kind: "control" }>["request"];
type ControlReceipt = NonNullable<WorkerObservation["control"]>;

export interface WorkerObserver {
  readonly handle: WorkerHandle;
  observe(handle: WorkerHandle, signal: AbortSignal): Promise<Result<WorkerObservation>>;
}

export interface ControlFence {
  refresh(): Promise<boolean>;
  stillReserved(): boolean;
}

export interface WorkerControlPort extends WorkerObserver {
  control(request: ControlRequest, signal: AbortSignal, fence?: ControlFence): Promise<Result<ControlReceipt>>;
}

async function bounded<T>(cancel: AbortSignal | undefined, call: (signal: AbortSignal) => Promise<Result<T>>) {
  const timeout = AbortSignal.timeout(10_000);
  const signal = cancel ? AbortSignal.any([cancel, timeout]) : timeout;
  if (signal.aborted) return;
  const deadline = Promise.withResolvers<undefined>();
  const abort = () => deadline.resolve(undefined);
  signal.addEventListener("abort", abort, { once: true });
  try {
    const result = await Promise.race([call(signal), deadline.promise]);
    if (!signal.aborted && result?.ok) return structuredClone(result.value);
  } catch {
    return;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

async function observe(handle: WorkerHandle, port: WorkerObserver, cancel?: AbortSignal, receipt?: ControlReceipt) {
  if (!sameWorker(handle, port.handle)) return;
  const read = await bounded(cancel, signal => port.observe(structuredClone(handle), signal));
  if (!read || !sameWorker(handle, port.handle)) return;
  return { ...read, control: receipt };
}

export async function checkOwnedWorker(worker: OwnedWorker, port: WorkerObserver, checkPr?: CheckHeldPr) {
  return reconcileWorker(worker, await observe(worker.handle, port), undefined, checkPr);
}

export function inspectReservedWorker(
  ctx: SimulatedContext, expected: OwnedWorker, port: WorkerObserver, receipt?: ControlReceipt, cancel?: AbortSignal,
) {
  const saved = structuredClone({ expected, receipt });
  return sampleReservedWorker(ctx, saved.expected, () => observe(saved.expected.handle, port, cancel, saved.receipt));
}

async function dispatch(
  worker: OwnedWorker, request: ControlRequest, port: WorkerControlPort,
  options: ControlFence & { cancel?: AbortSignal; checkPr?: CheckHeldPr },
) {
  const { handle } = worker;
  const { cancel, checkPr, refresh, stillReserved } = options;
  const fresh = await observe(handle, port, cancel);
  if (!await refresh() || !stillReserved() || !sameWorker(handle, port.handle)) return fresh;
  if (reconcileWorker(worker, fresh, request, checkPr).kind !== "control") return fresh;

  const reply = await bounded(cancel, signal => port.control(structuredClone(request), signal, { refresh, stillReserved }));
  const receipt = isDeepStrictEqual(reply, { ...request, outcome: "acknowledged" }) ? reply : undefined;
  return observe(handle, port, cancel, receipt);
}

export async function controlReservedWorker(
  ctx: SimulatedContext, expected: OwnedWorker, port: WorkerControlPort, action: WorkerControl["action"], cancel?: AbortSignal,
): Promise<Result<Exclude<WorkerDecision, { kind: "control" }>>> {
  const worker = structuredClone(expected);
  const intent = worker.state === "owned" ? { action, id: crypto.randomUUID() } : undefined;
  const read = (receipt?: ControlReceipt) => observe(worker.handle, port, cancel, receipt);
  const plan = await sampleReservedWorker(ctx, worker, read, intent);
  if (!plan.ok) return plan;
  if (plan.value.kind !== "control") return { ok: true, value: plan.value };
  const { worker: pending, request } = plan.value;
  const result = await sampleReservedWorker(ctx, pending, read, undefined,
    (refresh, stillReserved) => dispatch(worker, request, port, { refresh, stillReserved, cancel, checkPr: ctx.checkPr }));
  if (!result.ok) return result;
  if (result.value.kind === "control") return { ok: false, reason: "unexpected control request" };
  return { ok: true, value: result.value };
}
