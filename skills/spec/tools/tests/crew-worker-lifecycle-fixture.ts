import { realpathSync } from "node:fs";
import { controlCrew } from "./support/runtime/codex/crew-entry-control";
import { crewWorkerPass } from "./support/runtime/codex/crew-worker";
import { singleRun, type CrewWorkerAuthority, type WorkerWorld } from "./support/runtime/codex/crew-worker-read";
import type { WorkerTrialConnection } from "./support/runtime/codex/worker-trial";
import type { Tree } from "./tree";
import { lifecycleFixture } from "./worker-lifecycle-fixture";

export const runText = [
  "---", "spec: alpha", "runner: anton", "state: running", "workers: 1", "babysitters: 1", "---",
  "", "## Launched", "", "## Questions", "", "## Log", "", "## Unknown", "Keep me.", "",
].join("\n");

export function workerPassFixture(
  tree: Tree, repo?: NonNullable<Parameters<typeof lifecycleFixture>[1]>["repo"], document = runText,
  checkout?: NonNullable<Parameters<typeof lifecycleFixture>[1]>["checkout"],
) {
  const f = lifecycleFixture({ ...tree, root: realpathSync(tree.root) }, { repo, checkout });
  const { controller, sample, input, state, native } = f;
  controller.peerBinding = "original-daemon-and-reply";
  if (!repo) tree.write("spec-board/crew/run-alpha.md", document);
  const world: WorkerWorld = {
    board: async () => ({ ok: true, value: sample.inputs }),
    projectShip: () => sample.projectShip,
    checkout: async () => sample.checkouts[0],
    run: () => singleRun(controller.cwd, input.runner, "alpha"),
  };
  const registry = { identity: "main", tip: "d".repeat(40) };
  const authority: CrewWorkerAuthority = {
    sharedMachineDir: input.sharedMachineDir,
    async read(nonce, verify) {
      const lease = verify();
      return lease.ok ? { ok: true, value: {
        sample: nonce, controllers: state.controllers, coverage: sample.coverage, registry,
        legacy: sample.legacy, otherRepositoryReservations: sample.otherRepositoryReservations,
        held: sample.held, version: Bun.CryptoHasher.hash("sha256", document, "hex"),
      } } : lease;
    },
  };
  const { transport, interrupts } = recordingTransport(native);
  const pass = (deliveryRead?: Parameters<typeof crewWorkerPass>[2]["deliveryRead"], deliveryAction?: "reconcile") => crewWorkerPass(f.request, authority, {
    controller, world, runner: input.runner, deliveryRead, deliveryAction,
    ask: (request, ports) => controlCrew(request, ports, controller, input.runner),
    start: f.ports.codex.request, observe: native.ports.request,
    reconnect: async () => ({ ok: true, value: {
      world, observe: native.ports.request, interrupt: transport.interrupt, terminate: transport.terminate, cleanup: transport.cleanup,
      processReceipt: transport.processReceipt, close() { transport.closed++; },
    } }),
  });
  async function approve() {
    const asked = await pass();
    if (!asked.ok) throw Error(asked.reason);
    if (asked.value.kind !== "question") throw Error("expected approval question");
    state.question = asked.value.question;
    controller.selectionId = "answer";
    f.request.action = "confirm-resume";
  }
  return { ...f, authority, registry, world, pass, approve, transport, interrupts };
}

function recordingTransport(native: ReturnType<typeof lifecycleFixture>["native"]) {
  type Interrupt = WorkerTrialConnection["interrupt"];
  const interrupts: Parameters<Interrupt>[0][] = [];
  const transport: Pick<WorkerTrialConnection, "interrupt" | "terminate" | "cleanup" | "processReceipt"> & { closed: number } = {
    closed: 0,
    async interrupt(call) {
      interrupts.push(call);
      native.state.status = "interrupted";
      return { ok: true, value: {} };
    },
  };
  return { transport, interrupts };
}
