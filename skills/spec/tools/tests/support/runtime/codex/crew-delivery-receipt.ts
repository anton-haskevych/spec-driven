import { lstatSync, realpathSync } from "node:fs";
import { basename } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive } from "../../../../claims/atomic-file";
import { isRecord } from "../../../../core/frontmatter";
import { stateDirIn } from "../../../../core/git";
import { parseJson } from "../../../../core/json";
import { reservationDocument } from "../../../../crew/reservations-document";
import type { StartingWorker, WorkerHandle } from "../../../../crew/worker-ownership";
import type { Controller, CrewRequest, policy } from "./crew-entry-control";
import { readEntry } from "../../../../runtime/codex/managed-entry-intent";
import type { NativeObservation } from "../../../../runtime/codex/worker-observe";
import { deliveryInput, type WorkerStartPorts } from "./worker-start";
import { writerInstance } from "../../../../runtime/codex/writer-instance";

type Policy = NonNullable<ReturnType<typeof policy>>;
type Reply = NonNullable<NativeObservation["singleReply"]>;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
export const receiptPath = (common: string) => stateDirIn(common, "crew-delivery-pending.json");

function binding(controller: Controller, request: CrewRequest, machine: string, pin: Policy, marker: string) {
  const { common, delivery, origin, executionPath } = controller;
  if (!delivery || !controller.peerBinding || !/^crew-confirm-[a-f0-9]{64}\.json$/.test(marker)) return;
  const file = stateDirIn(common, marker);
  const text = readEntry(file);
  if (!text || realpathSync.native(file) !== file) return;
  return digest([marker, text, writerInstance(file), delivery, origin, executionPath, realpathSync(machine),
    request.mode, request.choices, pin]);
}

type Dispatch = Extract<Parameters<WorkerStartPorts["request"]>[0], { method: "turn/start" }>;

export function recordDeliveryIntent(controller: Controller, request: CrewRequest, machine: string, pin: Policy,
  approval: { file: string; text: string }, call: Dispatch) {
  const file = stateDirIn(controller.common, "crew", "reservations.json");
  const rows = reservationDocument(readEntry(file) ?? "", controller.common);
  const worker = rows?.[0];
  const choice = request.choices[0];
  if (rows?.length !== 1 || worker?.state !== "outcome-unknown" || worker.session?.id !== call.threadId
    || !choice || request.choices.length !== 1 || !isDeepStrictEqual(worker.reservation.target, choice.target)
    || worker.reservation.cwd !== choice.assignment.path || realpathSync.native(file) !== file
    || readEntry(approval.file) !== approval.text || !isDeepStrictEqual(call.input,
      deliveryInput(worker.reservation, choice.assignment.branch, choice.assignment.head, controller.installation))) return false;
  const marker = basename(approval.file);
  const key = binding(controller, request, machine, pin, marker);
  const text = JSON.stringify({ marker, launchKey: worker.reservation.launchKey, intent: digest([key, worker, writerInstance(file)]) });
  return !!key && createExclusive(receiptPath(controller.common), text, crypto.randomUUID());
}

function receipt(common: string) {
  const file = receiptPath(common);
  const text = readEntry(file);
  if (!text || realpathSync.native(file) !== file) return;
  const data = parseJson(text);
  if (!isRecord(data) || typeof data.marker !== "string") return;
  const instance = writerInstance(file);
  const current = () => isDeepStrictEqual(instance, writerInstance(file)) && readEntry(file) === text;
  return { file, text, data, marker: data.marker, current };
}

export function retireDeliveryIntent(handle: WorkerHandle) {
  const saved = receipt(handle.reservation.repository);
  if (saved && typeof saved.data.intent === "string" && saved.data.launchKey === handle.reservation.launchKey
    && saved.current()) changeIfUnchanged(saved.file, saved.text);
}

export function deliveryIntent(controller: Controller, request: CrewRequest, machine: string, pin: Policy,
  worker: StartingWorker, instance: string[]) {
  const saved = receipt(worker.reservation.repository);
  if (!saved) return;
  const { marker, file, text, current } = saved;
  const key = binding(controller, request, machine, pin, marker);
  if (!key || text !== JSON.stringify({ marker, launchKey: worker.reservation.launchKey, intent: digest([key, worker, instance]) })) return;
  return (handle: WorkerHandle, owned: string[], singleReply: Reply, history: string) => {
    if (!current() || key !== binding(controller, request, machine, pin, marker)
      || lstatSync(file + "." + process.pid, { throwIfNoEntry: false })) return;
    const accepted = digest([key, controller.peerBinding, handle, owned, singleReply, history]);
    changeIfUnchanged(file, text, JSON.stringify({ marker, singleReply, history, accepted }));
  };
}

export function acceptedDelivery(controller: Controller, request: CrewRequest, machine: string, pin: Policy,
  handle: WorkerHandle, instance: string[]) {
  const saved = receipt(handle.reservation.repository);
  if (!saved) return;
  const { marker, data: { singleReply, history, accepted } } = saved;
  if (!isRecord(singleReply) || typeof singleReply.inputId !== "string" || typeof singleReply.finalId !== "string"
    || typeof history !== "string" || saved.text !== JSON.stringify({ marker, singleReply, history, accepted })) return;
  const current = () => {
    const key = binding(controller, request, machine, pin, marker);
    return !!key && saved.current() && accepted === digest([key, controller.peerBinding, handle, instance, singleReply, history]);
  };
  const consume = () => current() && changeIfUnchanged(saved.file, saved.text);
  if (current()) return { current, consume, history, singleReply: { inputId: singleReply.inputId, finalId: singleReply.finalId } };
}
