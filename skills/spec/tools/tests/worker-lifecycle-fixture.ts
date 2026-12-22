import type { WorkerHandle } from "../crew/worker-ownership";
import type { WorkerObservation } from "../crew/worker-observation";
import { runWorkerLifecycle } from "./support/runtime/codex/worker-lifecycle";
import { reconnectFixture } from "./codex-worker-reconnect-fixture";
import { crewFixture } from "./crew-entry-fixture";
import { unwrap } from "./crew-tick-fixture";
import type { Tree } from "./tree";

export function lifecycleFixture(tree: Tree, options?: Parameters<typeof crewFixture>[1]) {
  const crew = crewFixture(tree, options);
  const native = reconnectFixture(crew);
  const { input, controller, ports, request } = crew;
  const start = () => runWorkerLifecycle(input, controller, native.ports, { kind: "start", ports, request });
  const reconnect = (handle: WorkerHandle, receipt?: WorkerObservation["control"]) =>
    runWorkerLifecycle(input, controller, native.ports, { kind: "reconnect", ports, handle, receipt });
  async function owned() {
    await crew.ask();
    const result = unwrap(await start());
    if (result.kind !== "wait") throw Error("expected running worker");
    return result.worker.handle;
  }
  return { ...crew, native, start, reconnect, owned };
}
