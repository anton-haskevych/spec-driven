import { realpathSync } from "node:fs";
import { join } from "node:path";
import { readIfPresent } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import { reservationDocument } from "../crew/reservations-document";
import { deliveryNativeFixture } from "./crew-delivery-archive-fixture";
import { registryFixture } from "./crew-registry-fixture";
import { workerPassFixture } from "./crew-worker-lifecycle-fixture";
import type { CrewSeed } from "./fixtures/codex-lifecycle/crew-setup";
import { receiptPass } from "./fixtures/codex-lifecycle/worker-pass";
import type { Tree } from "./tree";

type Host = Parameters<typeof receiptPass>[2];

export function receiptFixture(tree: Tree, real?: { seed: CrewSeed; runner: Host["runner"]; check: Host["check"] }) {
  // The reusable scheduler fixture enrolls its root. Never enroll the unregistered delivery seed.
  const repo = real && { common: realpathSync(tree.root), projectDir: real.seed.cwd, runner: real.runner };
  const f = workerPassFixture(tree, repo, undefined, real?.seed.request.choices[0]!.assignment ?? {
    path: realpathSync(tree.root), head: "c".repeat(40), base: { url: "/origin", branch: "main", head: "b".repeat(40) },
  });
  const { controller, state } = f;
  if (real) controller.common = join(real.seed.cwd, ".git");
  const { common, cwd, installation } = controller;
  const seed = real?.seed ?? { root: tree.root, cwd, request: f.request, generation: crypto.randomUUID(),
    plan: "b".repeat(40), markerInstance: ["fixture"] };
  const choice = seed.request.choices[0]!;
  const registry = registryFixture(cwd, common);
  controller.delivery = "isolated-catalog";
  controller.originUrl = choice.assignment.base.url;
  installation.root = join(seed.root, "catalog/plugins/cache/private");
  controller.executionPath = installation.skill = join(installation.root, "skills/spec/SKILL.md");
  const owner = choice.owner;
  if (!owner) throw Error("missing receipt owner");
  controller.owner.user = owner;
  state.request = "private worker receipt alpha 1";
  const file = stateDirIn(common, "crew", "reservations.json");
  const saved = () => reservationDocument(readIfPresent(file) ?? "", common)?.[0];
  const transport = {
    opens: 0, closes: 0,
    start: f.ports.codex.request,
    inspect: (_trial: ReturnType<typeof deliveryNativeFixture>) => {},
  };
  let trial: ReturnType<typeof deliveryNativeFixture> | undefined;
  const host: Host = {
    controller, daemon: ["socket"], workspace: registry.native.refreshWorkspace,
    check: real?.check ?? (() => ({ common, owner })),
    runner: { run(argv, options) {
      if (argv.join(" ") === "claude agents --json --all") return { code: 0, stdout: "[]", stderr: "" };
      return f.input.runner.run(argv, options);
    } },
    async connect() {
      transport.opens++;
      return { ok: true, value: {
        start: transport.start, close() { transport.closes++; },
        async read(call, signal) {
          if (!trial) {
            const worker = saved();
            if (worker?.state !== "owned") throw Error("missing owned handle");
            trial = deliveryNativeFixture(f, worker.handle, undefined, () => {
              registry.live.snapshot.sessions = f.sample.inputs.snapshot.sessions;
            });
            transport.inspect(trial);
          }
          return trial.host.rpc(call, signal);
        },
      } };
    },
  };
  const ask = () => receiptPass(seed, "question", host);
  const reply = () => receiptPass(seed, "reply", host);
  async function approve() {
    const result = await ask();
    if (!result.ok || result.value.kind !== "question") throw Error(result.ok ? "missing question" : result.reason);
    state.question = result.value.question;
    state.answer = "Yes, start one receipt-only worker";
    controller.selectionId = "approval";
  }
  const reconnect = (receipt: Parameters<typeof receiptPass>[3]) => {
    state.request = "private worker reconnect alpha 1";
    controller.selectionId = controller.originalTurn = "reconnect";
    controller.binding = "selected again";
    return receiptPass(seed, "reconnect", host, receipt);
  };
  function confirm(question: string) {
    state.question = question;
    state.answer = "Yes, archive this receipt-only worker";
    controller.selectionId = "archive";
  }
  const archive = (receipt: Parameters<typeof receiptPass>[3]) => receiptPass(seed, "archive", host, receipt);
  const archives = () => trial!.calls.filter(c => c.method === "thread/archive");
  return { ...f, host, seed, ask, reply, approve, transport, saved, registry, reconnect, confirm, archive, archives, trial: () => trial! };
}
