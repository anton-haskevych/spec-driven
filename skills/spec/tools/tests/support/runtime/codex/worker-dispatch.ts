import { realpathSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { runFileName } from "../../../../crew/deps";
import { createExclusive } from "../../../../claims/atomic-file";
import { isRecord } from "../../../../core/frontmatter";
import { stateDirIn } from "../../../../core/git";
import { parseJson } from "../../../../core/json";
import { reservationInstance } from "../../../../crew/reservation-instance";
import { reservationDocument, reservationOf } from "../../../../crew/reservations-document";
import type { WorkerRun } from "../../../../crew/worker-authority";
import type { StartingWorker, WorkerHandle } from "../../../../crew/worker-ownership";
import { confirmationFile } from "./crew-confirmation";
import type { Controller, CrewEntryPorts } from "./crew-entry-control";
import { readEntry } from "../../../../runtime/codex/managed-entry-intent";
import type { WorkerDispatch } from "./worker-reconnect";
import { dispatchRecord, type DispatchIntent } from "./worker-intent";
import { writerInstance } from "../../../../runtime/codex/writer-instance";

type Codex = CrewEntryPorts["codex"];
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function partialRoot(controller: Controller, cwd: string) {
  const file = stateDirIn(controller.common, "crew", "reservations.json");
  if (realpathSync.native(file) !== file) return;
  const rows = reservationDocument(readEntry(file) ?? "", controller.common);
  const worker = rows?.find(row => reservationOf(row).cwd === cwd);
  if (worker?.state !== "outcome-unknown" || !worker.session) return;
  return { worker, instance: reservationInstance(file, worker) };
}

function pin(controller: Controller, marker: string, worker: StartingWorker) {
  const row = partialRoot(controller, worker.reservation.cwd);
  if (!row || !isDeepStrictEqual(row.worker, worker) || controller.delivery || !controller.peerBinding
    || realpathSync.native(marker) !== marker || readEntry(marker + ".worker") !== undefined
    || readEntry(marker + ".ambiguous") !== undefined) throw Error("worker evidence changed");
  return digest([marker, readEntry(marker), writerInstance(marker), controller.peerBinding,
    controller.executionPath, controller.installation, row]);
}

function capture(controller: Controller, marker: string, qualification: DispatchIntent) {
  const { reservation, session, input } = qualification.binding;
  const worker = { state: "outcome-unknown", reservation, session } as const;
  const binding = pin(controller, marker, worker);
  const file = marker + ".qualification";
  const text = JSON.stringify({ binding, qualification });
  if (readEntry(marker + ".sent") !== undefined || !createExclusive(file, text, crypto.randomUUID())) {
    throw Error("prior worker dispatch");
  }
  const key = digest([text, writerInstance(file)]);
  const current = () => binding === pin(controller, marker, worker)
    && key === digest([readEntry(file), writerInstance(file)]);
  let sent = false;
  function accepted(frame: string) {
    const parsed = parseJson(frame);
    if (sent || !current() || !isRecord(parsed) || !Number.isSafeInteger(parsed.id)
      || !isDeepStrictEqual(parsed, { id: parsed.id, method: "turn/start", params: { threadId: session.id, input } })
      || !createExclusive(marker + ".sent", JSON.stringify({ key, frame }), crypto.randomUUID())) {
      createExclusive(marker + ".ambiguous", "hold", crypto.randomUUID());
      throw Error("ambiguous dispatch");
    }
    sent = true;
  }
  const expected = { method: "turn/start", threadId: session.id, input };
  return { accepted, current, expected, sent: () => sent };
}

export function recordingStart(controller: Controller, run: WorkerRun, codex: Codex): Codex {
  const marker = confirmationFile(controller, run);
  let record: ReturnType<typeof capture> | undefined;
  let supported: (() => boolean) | undefined;
  return {
    get source() { return codex.source; },
    cancel: codex.cancel,
    delegation: codex.delegation,
    prepareDispatch(intent, current) {
      if (record || !current()) throw Error("dispatch authority changed");
      record = capture(controller, marker, structuredClone(intent));
      supported = current;
    },
    async request(call, signal) {
      if (call.method !== "turn/start") return codex.request(call, signal);
      if (!record && (!run.capacityScope || controller.delivery)) return codex.request(call, signal);
      const ready = () => !!record && !record.sent() && record.current() && !!supported?.()
        && isDeepStrictEqual(call, record.expected);
      if (!record || !ready()) throw Error("dispatch authority changed");
      const response = await codex.request(call, signal, record.accepted, ready);
      if (!record.sent() || !record.current()) throw Error("dispatch missing");
      return response;
    },
  };
}

function decode(qualification: unknown, frame: unknown, worker: StartingWorker): WorkerDispatch | undefined {
  const { reservation, session } = worker;
  if (!session || !isRecord(qualification) || !isRecord(qualification.binding) || !isRecord(frame)
    || !Number.isSafeInteger(frame.id) || frame.method !== "turn/start" || !isRecord(frame.params)) return;
  const { threadId, input } = frame.params;
  const { sample } = qualification.binding;
  if (threadId !== session.id || !Array.isArray(input) || input.length !== 2 || typeof sample !== "string") return;
  const [text, skill] = input;
  if (!isRecord(text) || text.type !== "text" || typeof text.text !== "string" || !isRecord(skill)
    || skill.type !== "skill" || skill.name !== "spec" || typeof skill.path !== "string") return;
  const request: WorkerDispatch["request"] = { method: "turn/start", threadId, input: [
    { type: "text", text: text.text }, { type: "skill", name: "spec", path: skill.path },
  ] };
  const verified = dispatchRecord(qualification, { sample, reservation, session, input: request.input });
  if (!verified || !isDeepStrictEqual(frame, {
    id: frame.id, method: request.method, params: { threadId, input: request.input },
  })) return;
  return { qualification: verified, request };
}

function readDispatch(marker: string, worker: StartingWorker) {
  const file = marker + ".qualification";
  const sent = marker + ".sent";
  const first = readEntry(file);
  const second = readEntry(sent);
  if (!first || !second || readEntry(marker + ".ambiguous") !== undefined) return;
  const key = digest([first, writerInstance(file)]);
  const qualified = parseJson(first);
  const outbound = parseJson(second);
  if (!isRecord(qualified) || !isRecord(outbound) || typeof outbound.frame !== "string"
    || second !== JSON.stringify({ key, frame: outbound.frame })) return;
  const record = decode(qualified.qualification, parseJson(outbound.frame), worker);
  if (!record || !isDeepStrictEqual(qualified, { binding: qualified.binding, qualification: record.qualification })) return;
  return { record, binding: qualified.binding, version: digest([key, second, writerInstance(sent)]) };
}

export function ownedDispatch(marker: string, { reservation, session }: Pick<WorkerHandle, "reservation" | "session">) {
  return readDispatch(marker, { state: "outcome-unknown", reservation, session })?.version;
}

export function dispatchReader(controller: Controller, marker: string, worker: StartingWorker) {
  let stamp: string | undefined;
  return () => {
    const saved = readDispatch(marker, worker);
    if (!saved || saved.binding !== pin(controller, marker, worker)) return [];
    stamp ??= saved.version;
    return stamp === saved.version ? [saved.record] : [];
  };
}

interface Start {
  handle: WorkerHandle;
  instance: ReturnType<typeof writerInstance>;
  scoped: boolean;
  tip: string;
}

function occupancy(marker: { file: string; text: string }, handle: WorkerHandle, instance: string[], receipt: string) {
  return digest([marker, writerInstance(marker.file), handle, instance, ownedDispatch(marker.file, handle), receipt]);
}

export function attributedStart(file: string, handle: WorkerHandle) {
  const text = readEntry(file);
  const raw = readEntry(file + ".worker");
  const receipt = parseJson(raw ?? "");
  const path = stateDirIn(handle.reservation.repository, "crew", "reservations.json");
  if (!text || !isRecord(receipt) || receipt.schema !== 2 || typeof receipt.binding !== "string"
    || typeof receipt.tip !== "string" || !ownedDispatch(file, handle)) return false;
  const { schema, binding, tip } = receipt;
  const instance = reservationInstance(path, { state: "owned", handle });
  const proof = occupancy({ file, text }, handle, instance, JSON.stringify({ schema, binding, tip }));
  return raw === JSON.stringify({ schema, binding, tip, occupancy: proof });
}

export function startReceipt(controller: Controller, marker: { file: string; text: string }, start: Start) {
  // A rollback to an old "owned" row must not erase a later interrupt or archive intent.
  const { handle, instance, scoped, tip } = start;
  const pin = [marker, writerInstance(marker.file), controller.peerBinding, controller.executionPath, handle, instance];
  if (scoped) {
    const version = ownedDispatch(marker.file, handle);
    if (!version) return;
    pin.push(version);
  }
  const legacy = digest(pin);
  const binding = digest([...pin, tip]);
  const file = marker.file + ".worker";
  const previous = JSON.stringify({ schema: 2, binding, tip });
  // Earlier single-worker receipts still permit observation of their exact
  // dispatch. They cannot establish sibling occupancy for a new admission.
  const text = !scoped || readEntry(file) === previous ? previous :
    JSON.stringify({ schema: 2, binding, tip, occupancy: occupancy(marker, handle, instance, previous) });
  return { handle, file, text,
    legacy: JSON.stringify({ schema: 1, binding: legacy }) };
}

export function pinWorkerControl(controller: Controller, run: WorkerRun, handle: WorkerHandle) {
  try {
    if (controller.delivery || !run.capacityScope || !controller.peerBinding || (run.spec !== null && run.spec !== handle.reservation.target.spec)) return;
    const file = confirmationFile(controller, run);
    const text = readEntry(file);
    const marker = parseJson(text ?? "");
    const receipt = file + ".worker";
    const saved = parseJson(readEntry(receipt) ?? "");
    if (!text || !isRecord(marker) || marker.selectionId !== controller.selectionId
      || !isRecord(saved) || saved.schema !== 2 || typeof saved.tip !== "string") return;
    const original = writerInstance(receipt);
    const runFile = stateDirIn(controller.common, "crew", runFileName(run.spec ?? undefined));
    const runInstance = writerInstance(runFile);
    const rows = stateDirIn(controller.common, "crew", "reservations.json");
    const instance = reservationInstance(rows, { state: "owned", handle });
    // Intent and readback each replace the file. A replacement within one state is never expected.
    const states = new Map([["owned", writerInstance(rows)]]);
    const start = { handle, instance, scoped: true, tip: saved.tip };
    const dispatch = readDispatch(file, { state: "outcome-unknown", session: handle.session, reservation: handle.reservation });
    if (!dispatch) return;
    const current = () => {
      if (controller.delivery || file !== confirmationFile(controller, run) || realpathSync.native(file) !== file
        || !isDeepStrictEqual(runInstance, writerInstance(runFile))
        || readEntry(file) !== text || controller.selectionId !== marker.selectionId
        || !isDeepStrictEqual(original, writerInstance(receipt)) || realpathSync.native(rows) !== rows) return false;
      const expected = startReceipt(controller, { file, text }, start);
      if (!expected || expected.text !== readEntry(receipt)) return false;
      const workers = reservationDocument(readEntry(rows) ?? "", controller.common);
      const row = workers?.find(w => reservationOf(w).launchKey === handle.reservation.launchKey);
      if (!row || !("handle" in row) || !isDeepStrictEqual(row.handle, handle)) return false;
      const version = writerInstance(rows);
      if (!states.has(row.state)) states.set(row.state, version);
      return isDeepStrictEqual(states.get(row.state), version);
    };
    if (current()) return { current, record: dispatch.record, handle, tip: saved.tip };
  } catch { return; }
}

export type ControlProof = NonNullable<ReturnType<typeof pinWorkerControl>>;
