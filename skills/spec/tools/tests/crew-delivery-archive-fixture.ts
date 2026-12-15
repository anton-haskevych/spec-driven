import { writeFileSync } from "node:fs";
import { readIfPresent } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import { reservationDocument } from "../crew/reservations-document";
import type { WorkerHandle } from "../crew/worker-ownership";
import { launchTitle } from "../launch/title";
import { confirmation, policy } from "./support/runtime/codex/crew-confirmation";
import { readDelivery } from "./support/runtime/codex/crew-delivery";
import { archiveCrewDelivery } from "./support/runtime/codex/crew-delivery-archive";
import { recordDeliveryIntent } from "./support/runtime/codex/crew-delivery-receipt";
import { crewWorkerReader } from "./support/runtime/codex/crew-worker-read";
import type { DeliveryReceipt, DeliveryRpc } from "./support/runtime/codex/delivery-archive-native";
import { startReceipt } from "./support/runtime/codex/worker-dispatch";
import { deliveryInput } from "./support/runtime/codex/worker-start";
import type { WorkerInput } from "../runtime/codex/worker-start-native";
import { writerInstance } from "../runtime/codex/writer-instance";
import { lease } from "./crew-registry-fixture";
import { unwrap } from "./crew-tick-fixture";
import type { workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { runtimeSession } from "./runtime-claim-factories";

type Fixture = ReturnType<typeof workerPassFixture>;

export async function deliveryArchiveFixture(f: Fixture,
  verified = () => true, onRosterChange = () => {}) {
  const started = await f.pass();
  if (!started.ok || !("follow" in started) || started.value.capacity !== "hold"
    || started.value.worker.state !== "owned") throw Error("missing delivery worker");
  const { handle } = started.value.worker;
  const trial = deliveryNativeFixture(f, handle, verified, onRosterChange);
  const received = unwrap(await readDelivery(handle, started.follow));
  const archive = () => archiveCrewDelivery(f.request, received, trial.host);
  return { ...trial, archive, received };
}

export function completedDelivery(handle: WorkerHandle): DeliveryReceipt {
  return { kind: "delivered", capacity: "hold", turn: {
    handle: structuredClone(handle), newestTurn: handle.turn, activity: "completed",
    children: { yielded: "clear", foreground: "unknown", descendants: "unknown" },
    report: handle.reservation.launchKey, actionCount: 0, singleReply: { inputId: "msg", finalId: "report" },
  } };
}

// Start after the single launch. Keep the real approval, durable file identities,
// roster checks, RPC history and archive transaction. Never populate the send log.
function seed(f: Fixture) {
  const { controller, choice: { target, assignment }, input: { expected } } = f;
  const { machine, user } = expected.owner;
  const { source, revision } = controller.installation;
  f.session.id = crypto.randomUUID();
  f.ack.id = crypto.randomUUID();
  const handle: WorkerHandle = {
    reservation: { machine, user, target: structuredClone(target), source: { ...source }, revision, cwd: assignment.path,
      repository: expected.repository, run: expected.run, generation: expected.generation, slot: 1, launchKey: crypto.randomUUID() },
    session: { source: { ...source }, id: f.session.id }, turn: f.ack.id,
  };
  const marker = confirmation(controller, expected, f.state.question);
  const file = stateDirIn(controller.common, "crew", "reservations.json");
  writeFileSync(marker.file, marker.text);
  const input = deliveryInput(handle.reservation, assignment.branch, assignment.head, controller.installation);
  const native = () => nativeHistory(f, handle, launchTitle(target.spec, target.kind, target.id), input);
  return { handle, marker, file, input, native };
}

export async function pendingDeliveryFixture(f: Fixture) {
  const { handle, marker, file, input, native } = seed(f);
  const { session, reservation } = handle;
  const read = crewWorkerReader(f.controller, f.request.spec, f.authority, f.world);
  const pin = policy(unwrap(await read("fixture", lease)), f.request);
  const worker = { state: "outcome-unknown", reservation, session } as const;
  writeFileSync(file, JSON.stringify({ schemaVersion: 1, workers: [worker] }));
  if (!pin || !recordDeliveryIntent(f.controller, f.request, f.authority.sharedMachineDir, pin, marker,
    { method: "turn/start", threadId: session.id, input })) throw Error("invalid delivery intent");
  return native();
}

export function deliveredFixture(f: Fixture) {
  const { handle, marker, file, native } = seed(f);
  writeFileSync(file, JSON.stringify({ schemaVersion: 1, workers: [{ state: "owned", handle }] }));
  const start = startReceipt(f.controller, marker, { handle, instance: writerInstance(file), scoped: false, tip: f.registry.tip });
  if (!start) throw Error("invalid delivery receipt");
  writeFileSync(start.file, start.text);
  const trial = native();
  const received = completedDelivery(handle);
  const archive = () => archiveCrewDelivery(f.request, received, trial.host);
  return { ...trial, archive, received };
}

export function deliveryNativeFixture(f: Fixture, handle: WorkerHandle,
  verified = () => true, onRosterChange = () => {}) {
  const sent = f.calls.find(c => c.method === "turn/start");
  const title = f.calls.find(c => c.method === "thread/name/set");
  if (!sent || !title) throw Error("missing delivery request");
  return nativeHistory(f, handle, title.name, sent.input, verified, onRosterChange);
}

function nativeHistory(f: Fixture, handle: WorkerHandle, name: string, input: WorkerInput,
  verified = () => true, onRosterChange = () => {}) {
  const { controller, authority, world, native, sample: { inputs: { snapshot } } } = f;
  if (!controller.delivery) throw Error("missing private trial");
  const { reservation: { cwd, launchKey }, session } = handle;
  const user = { type: "userMessage", id: "msg", content: structuredClone(input) };
  const final = { type: "agentMessage", id: "report", text: launchKey, phase: "final_answer" };
  const items: Record<string, unknown>[] = [user, { id: "reason", type: "reasoning" }, final];
  native.state.loaded = true;
  native.state.actions = [items[1]!, user];
  native.state.report = launchKey;
  native.state.status = "completed";
  const live = runtimeSession(structuredClone(session), { cwd, status: "idle", name });
  snapshot.sessions = [...snapshot.sessions, live];
  onRosterChange();
  const file = stateDirIn(controller.common, "crew", "reservations.json");
  const saved = () => reservationDocument(readIfPresent(file) ?? "", controller.common);
  const calls: Parameters<DeliveryRpc>[0][] = [];
  const state = {
    archived: false, listed: true, histories: 0, intent: saved(), active: true,
    before: (_call: Parameters<DeliveryRpc>[0]) => {},
  };
  const root = { id: session.id, cwd, name, createdAt: 40, ephemeral: false };
  const rpc: DeliveryRpc = async (call, signal) => {
    calls.push(call);
    state.before(call);
    const thread = { ...native.thread(), ...root, status: { type: state.archived ? "notLoaded" : "idle" } };
    if (call.method === "thread/archive") {
      state.intent = saved();
      state.archived = true;
      snapshot.sessions = snapshot.sessions.filter(s => s !== live);
      onRosterChange();
      return { ok: true, value: {} };
    }
    if (call.method === "thread/list") return { ok: true, value: { data: state.listed ? [thread] : [], nextCursor: null } };
    if (call.method === "thread/read") {
      if (call.includeTurns) state.histories++;
      const turns = [{ id: f.ack.id, status: native.state.status, items },
        ...(native.state.later ? [{ id: "later", status: "inProgress", items: [] }] : [])];
      return { ok: true, value: { thread: { ...thread, turns: call.includeTurns ? turns : [] } } };
    }
    return native.ports.request(call, signal);
  };
  const host = { runner: f.input.runner, controller, world, authority, rpc,
    delivery: { binding: controller.delivery, current: () => state.active, verified } };
  return { file, state, live, saved, calls, host, user, final, items, root, handle };
}
