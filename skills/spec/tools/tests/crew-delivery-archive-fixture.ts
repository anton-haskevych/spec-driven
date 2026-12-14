import { readIfPresent } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import type { WorkerHandle } from "../crew/worker-ownership";
import { reservationDocument } from "../crew/reservations-document";
import { readDelivery } from "../runtime/codex/crew-delivery";
import { archiveCrewDelivery } from "../runtime/codex/crew-delivery-archive";
import type { DeliveryRpc } from "../runtime/codex/delivery-archive-native";
import { unwrap } from "./crew-tick-fixture";
import type { workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { runtimeSession } from "./runtime-claim-factories";

export async function deliveryArchiveFixture(f: ReturnType<typeof workerPassFixture>,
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

export function deliveryNativeFixture(f: ReturnType<typeof workerPassFixture>, handle: WorkerHandle,
  verified = () => true, onRosterChange = () => {}) {
  const { controller, authority, world, native, sample: { inputs: { snapshot } } } = f;
  if (!controller.delivery) throw Error("missing private trial");
  const sent = f.calls.find(c => c.method === "turn/start");
  const title = f.calls.find(c => c.method === "thread/name/set");
  if (!sent || !title) throw Error("missing delivery request");
  const { reservation: { cwd, launchKey }, session } = handle;
  const user = { type: "userMessage", id: "msg", content: structuredClone(sent.input) };
  const final = { type: "agentMessage", id: "report", text: launchKey, phase: "final_answer" };
  const items: Record<string, unknown>[] = [user, { id: "reason", type: "reasoning" }, final];
  native.state.loaded = true;
  native.state.actions = [items[1]!, user];
  native.state.report = launchKey;
  native.state.status = "completed";
  const live = runtimeSession(structuredClone(session), { cwd, status: "idle", name: title.name });
  snapshot.sessions = [...snapshot.sessions, live];
  onRosterChange();
  const file = stateDirIn(controller.common, "crew", "reservations.json");
  const saved = () => reservationDocument(readIfPresent(file) ?? "", controller.common);
  const calls: Parameters<DeliveryRpc>[0][] = [];
  const state = {
    archived: false, listed: true, histories: 0, intent: saved(), active: true,
    before: (_call: Parameters<DeliveryRpc>[0]) => {},
  };
  const root = { id: session.id, cwd, name: title.name, createdAt: 40, ephemeral: false };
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
