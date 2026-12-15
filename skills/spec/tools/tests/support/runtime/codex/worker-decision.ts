import { isDeepStrictEqual } from "node:util";
import type { WorkerHandle } from "../../../../crew/worker-ownership";
import type { WorkerDecision } from "../../../../crew/worker-reconcile";
import { terminalWord } from "../../../../launch/request";

interface PendingRequest {
  handle: WorkerHandle;
  id: number | string;
  method: string;
  itemId: string;
  connection: string;
  proposal: string;
}

export interface DecisionReader {
  liveConnection?(): string | undefined;
  pendingRequests?(): readonly PendingRequest[];
}

export function decisionReader(host: DecisionReader): DecisionReader {
  return { liveConnection: () => host.liveConnection?.(), pendingRequests: () => host.pendingRequests?.() ?? [] };
}

const token = (id: string) => typeof id === "string" && id.trim() === id && terminalWord(id);

function current(reader: DecisionReader, handle: WorkerHandle) {
  try { return pending(reader, handle); }
  catch { return undefined; }
}

function pending(reader: DecisionReader, handle: WorkerHandle) {
  const generation = reader.liveConnection?.();
  if (!generation || !token(generation)) return;
  const rows = reader.pendingRequests?.();
  const request = rows?.[0];
  if (!Array.isArray(rows) || rows.length !== 1 || !request || !isDeepStrictEqual(request.handle, handle)) return;
  const { id, itemId, method, connection, proposal } = request;
  if (generation !== connection || generation !== reader.liveConnection?.()
    || typeof proposal !== "string" || !/^[a-f0-9]{64}$/.test(proposal)) return;
  if (!token(itemId) || !(typeof id === "number" ? Number.isSafeInteger(id) && id >= 0 : token(id))) return;
  if (method !== "item/tool/requestUserInput" && method !== "item/commandExecution/requestApproval"
    && method !== "item/fileChange/requestApproval") return;
  return { handle: structuredClone(handle), id, method, itemId, connection, proposal };
}

type Observation = Exclude<WorkerDecision, { kind: "control" }>;
export type RoutedObservation = Observation & { route?: PendingRequest };

// A flag can explain a hold. Only a still-pending request can identify its destination.
export function decisionRoute(reader: DecisionReader, handle: WorkerHandle) {
  const before = current(reader, handle);
  return (observed: Observation): RoutedObservation => {
    if (!before || observed.kind !== "attention" || observed.worker.state !== "owned"
      || !isDeepStrictEqual(observed.worker.handle, handle)) return observed;
    const reason = before.method === "item/tool/requestUserInput" ? "input" : "approval";
    if (observed.reason !== reason || !isDeepStrictEqual(before, current(reader, handle))) return observed;
    return { ...observed, get route() {
      return isDeepStrictEqual(before, current(reader, handle)) ? structuredClone(before) : undefined;
    } };
  };
}
