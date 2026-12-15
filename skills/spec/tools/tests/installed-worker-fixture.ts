import { isDeepStrictEqual } from "node:util";
import type { CrewWorkerAuthority } from "./support/runtime/codex/crew-worker-read";
import { workerSender, type InstalledWorkerReader } from "./support/runtime/codex/crew-worker-host";
import type { WorkerStartRpc } from "../runtime/codex/worker-start-native";
import type { WorkerTrialConnection } from "./support/runtime/codex/worker-trial";
import type { workerPassFixture } from "./crew-worker-lifecycle-fixture";

export function installedFixture(f: ReturnType<typeof workerPassFixture>, authority: CrewWorkerAuthority = f.authority,
  observe: WorkerTrialConnection["observe"] = f.native.ports.request) {
  const runtime = { socketPath: "/fixture", cliVersion: "fixture-cli", appServerVersion: "fixture-server" };
  const events = { opens: 0, closes: 0, unexpected: 0, sends: 0 };
  const unexpected = async (): Promise<never> => { events.unexpected++; throw Error("unexpected action"); };
  const controller = { ...f.controller };
  const start: WorkerStartRpc["request"] = (call, signal, accepted, current) => {
    if (call.method !== "turn/start") return f.ports.codex.request(call, signal, accepted, current);
    return workerSender({
      close() {},
      async request(method, params, witness) {
        if (!isDeepStrictEqual(call, { method, ...params })) return unexpected();
        events.sends++;
        return f.ports.codex.request(call, signal, witness);
      },
    }, controller, () => true)(call, signal, accepted, current);
  };
  const read: InstalledWorkerReader = async (input, delivery) => {
    if (delivery || !isDeepStrictEqual(input, f.request) || input.action !== "confirm-resume") return unexpected();
    return { ok: true, value: {
      authority, controller, runner: f.input.runner, runtime,
      async connect() {
        events.opens++;
        return { ok: true, value: {
          world: f.world, start, observe, deliveryRead: unexpected, deliveryRpc: unexpected,
          interrupt: unexpected, close() { events.closes++; },
        } };
      },
    } };
  };
  return { read, events, controller, runtime };
}
