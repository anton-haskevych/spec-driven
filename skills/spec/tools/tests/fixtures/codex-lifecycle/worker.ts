/**
 * Private controller procedure for a separately authorized trial
 *
 * 1. Keep the JSON from the existing crew-setup.ts fixture (seedCrewTrial).
 *    Leave its plan local. Skip crew-register.ts. Require the private candidate
 *    including these test fixtures in <root>/catalog/plugins/cache and its
 *    already running catalog at <root>/catalog.sock. Compare the fixture files
 *    to the reviewed commit too, since the candidate digest excludes tests.
 *    Seed with TMPDIR=/tmp or retain the physical TMPDIR through every pass.
 *    Use the direct Unix socket or its verified Darwin daemon endpoint. Keep the same Git identity,
 *    daemon, installer and catalog socket through archive.
 * 2. In seed.cwd the original active Codex caller must have selected that
 *    package's skills/spec/SKILL.md with exactly "private worker receipt alpha 1".
 *    Use the configured local daemon and inherited identity, with CODEX_HOME
 *    unset. Never substitute a session ID, change trust or synthesize a reply.
 * 3. From that installed skills/spec/tools/tests/fixtures/codex-lifecycle/worker.ts
 *    import runInstalledWorkerReceipt. Await (seed, "question") and return
 *    value.question verbatim as the final answer. Only on the immediately
 *    following native user turn "Yes, start one receipt-only worker" await
 *    (seed, "reply") once from the same module, checkout and caller.
 * 4. Require kind "delivered" with capacity "hold". The trial persists the
 *    complete receipt before returning. The call closes its connection.
 *    Preserve worker-approval.json, worker-receipt.json and the reservation
 *    under work/.git/spec-board/crew. The start approval ends here.
 * 5. Later, in the same controller thread, select the same installed skill
 *    with exactly "private worker reconnect alpha 1". In a new invocation
 *    await runInstalledWorkerReceipt(seed, "reconnect"). Require
 *    "reconnected" and "hold". Return value.question verbatim as the final
 *    answer. Keep worker-archive.json. This pass only observes the worker.
 *    A lost stdout response can be read again on that same active turn.
 * 6. Only on the immediately following native user turn "Yes, archive this
 *    receipt-only worker" await runInstalledWorkerReceipt(seed, "archive")
 *    once. Require "archived", "release" and the same turn.handle as the
 *    reconnect observation. Retain the trial for review.
 *
 * Stop on any refusal, disconnect, missing evidence or uncertainty. Never
 * retry, register, resume an unloaded worker, or manually release a slot.
 * Covers one tool-free receipt only. No phase execution, process cleanup,
 * interruption, handoff or publication. Skill selection does not prove hooks.
 */
import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../../../claims/managed-store";
import { gitAt, stateDirIn } from "../../../core/git";
import { systemAsyncRunner, systemRunner, type Runner } from "../../../core/run";
import { reservationDocument } from "../../../crew/reservations-document";
import { LOCAL_CODEX } from "../../../hooks/codex-scope";
import { currentCheckout } from "../../../launch/managed";
import { captureRestartCodex } from "../../../runtime/codex/active-capture";
import { inspectCandidate } from "../../../runtime/codex/candidate";
import { openDelivery } from "../../support/runtime/codex/crew-delivery";
import type { Controller } from "../../support/runtime/codex/crew-entry-control";
import type { DeliveryRpc } from "../../support/runtime/codex/delivery-archive-native";
import { readCodexInstallation } from "../../../runtime/codex/installation";
import { readProofFile } from "../../../runtime/codex/launch-witness";
import { managedReaders } from "../../../runtime/codex/managed";
import { connectPickup } from "../../../runtime/codex/pickup-native";
import { localDaemon } from "../../../runtime/codex/probe";
import type { WorkerStartRpc } from "../../../runtime/codex/worker-start-native";
import { socketInstance } from "../../../runtime/codex/writer-instance";
import { checkWorkerSeed, type CrewSeed } from "./crew-setup";
import { installedReceipt, type WorkerReceipt } from "./worker-follow";
import { receiptPass, type Stage } from "./worker-pass";

const refused = { ok: false, capacity: "hold", reason: "Cannot verify the isolated trial and active native caller." } as const;
const guidance = {
  invocation: "Check the original controller checkout, native home and stage.",
  seed: "Check the private marker, Git identity, clean worktrees and reservation.",
  candidate: "Check the executing installation and package revision.",
  catalog: "Verify the isolated installation and catalog socket.",
  daemon: "Verify the configured local Codex daemon and its socket.",
  discovery: "Verify complete native session coverage and the controller's original checkout.",
  selection: "Verify the selected installed skill and the exact request or immediately following reply.",
  receipt: "Verify the original saved receipt and owned reservation.",
} as const;
const runner: Runner = { run(argv, options) {
  return systemRunner.run(argv, { ...options, env: { ...options?.env, GIT_ALLOW_PROTOCOL: "file" } });
} };

export async function runInstalledWorkerReceipt(input: CrewSeed, stage: Stage, receipt?: WorkerReceipt) {
  let gate: keyof typeof guidance = "invocation";
  const stop = () => ({ ...refused, reason: "[" + gate + "] " + guidance[gate] + " Preserve any reservations." });
  try {
    const seed = structuredClone(input);
    const supplied = structuredClone(receipt);
    const follow = stage === "reconnect" || stage === "archive";
    const { cwd, request, generation } = seed;
    if ((!follow && (supplied !== undefined || (stage !== "question" && stage !== "reply"))) || process.env.CODEX_HOME
      || realpathSync.native(process.cwd()) !== cwd || dirname(cwd) !== seed.root
      || !isDeepStrictEqual(Object.keys(seed).sort(), ["cwd", "generation", "markerInstance", "plan", "request", "root"])) return stop();
    gate = "seed";
    const dir = join(cwd, ".git");
    const saved = follow ? reservationDocument(readProofFile(stateDirIn(dir, "crew", "reservations.json")) ?? "", dir) : undefined;
    const owned = saved?.length === 1 && saved[0]?.state === "owned" ? saved[0] : undefined;
    if (follow && !owned) return stop();
    const { project, common } = checkWorkerSeed(seed, runner, owned);
    const git = gitAt(cwd, runner);
    const origin = claimOriginKey(git);
    if (!origin.ok || !origin.value) return stop();
    gate = "candidate";
    const assets = inspectCandidate(join(import.meta.dir, "../../../../../.."));
    if (!assets.ok) return stop();
    const { root, revision } = assets.value;
    const skill = join(root, "skills/spec/SKILL.md");
    gate = "catalog";
    const delivery = await openDelivery(request, generation);
    if (!delivery) return stop();
    try {
      gate = "daemon";
      const daemon = await localDaemon(systemAsyncRunner);
      if (!daemon.ok) return stop();
      const endpoint = daemon.value.socketPath;
      const socket = socketInstance(endpoint);
      gate = "discovery";
      const native = await managedReaders(cwd, "codex", delivery.readers);
      if (!native.ok || native.value.common !== common) return stop();
      const { own, holder, refreshWorkspace } = native.value;
      gate = "selection";
      const capture = await captureRestartCodex({ cwd, expectedOwn: own, revision },
        stage === "question" || stage === "reconnect" ? "question" : "reply", delivery.catalog);
      if (!capture.ok) return stop();
      gate = "receipt";
      const { path, base, branch, head } = request.choices[0]!.assignment;
      const bound = () => !process.env.CODEX_HOME && realpathSync.native(process.cwd()) === cwd
        && project.current() && delivery.current() && isDeepStrictEqual(socket, socketInstance(endpoint));
      const controller: Controller = {
        ...capture.value, cwd, common, originUrl: base.url, origin: origin.value, delivery: delivery.binding,
        installation: { ...assets.value, skill, source: LOCAL_CODEX },
        owner: { session: own, machine: holder.host, user: holder.user },
        async current() {
          if (!bound() || !delivery.verified() || !isDeepStrictEqual(daemon, await localDaemon(systemAsyncRunner))) return false;
          const worker = await readCodexInstallation({ source: LOCAL_CODEX, cwd: path, skillPath: skill, revision }, delivery.catalog);
          return worker.ok && worker.value.root === root && (await capture.value.refresh()).ok
            && isDeepStrictEqual(origin, claimOriginKey(git)) && bound();
        },
      };
      const received = owned && installedReceipt(seed, controller, owned.handle);
      if ((follow && !received) || (supplied !== undefined && !isDeepStrictEqual(received, supplied))) return stop();
      return await receiptPass(seed, stage, {
        runner, controller, daemon: [endpoint, ...socket], check: checkWorkerSeed, workspace: refreshWorkspace,
        async connect() {
          if (!bound()) return refused;
          const connection = await connectPickup(endpoint);
          if (!connection.ok) return refused;
          const rpc = connection.value;
          const send: WorkerStartRpc["request"] & DeliveryRpc = async ({ method, ...params }, signal) => {
            if (signal.aborted || !bound()) return refused;
            if (method === "thread/archive" && (stage !== "archive" || !received || !("threadId" in params)
              || params.threadId !== received.turn.handle.session.id || !delivery.verified() || !bound())) return refused;
            if (method === "thread/start" || method === "thread/name/set" || method === "turn/start") {
              if (stage !== "reply" || !(await capture.value.refresh(signal)).ok || !bound() || !delivery.verified() || !currentCheckout(cwd, {
                cwd: path, branch, commit: head, installation: controller.installation, mode: "execute",
                spec: "alpha", phase: "1", group: "A",
              }, runner) || signal.aborted) return refused;
            }
            const result = await rpc.request(method, params);
            return !signal.aborted && bound() ? result : refused;
          };
          return { ok: true, value: { start: send, read: send, close: () => rpc.close() } };
        },
      }, received);
    } finally { delivery.close(); }
  } catch { return stop(); }
}
