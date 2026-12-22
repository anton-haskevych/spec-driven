// Private fixture orchestration. Only worker.ts supplies real native ports.
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, createExclusive } from "../../../claims/atomic-file";
import { isRecord } from "../../../core/frontmatter";
import { stateDirIn } from "../../../core/git";
import type { Result } from "../../../core/result";
import { reserveWorker, type ReservationContext } from "../../../crew/reservations";
import { observeReservedWorker, recoverWorkerLaunch } from "../../support/crew/simulated-reservations";
import type { ReservedWorker } from "../../../crew/reservations-document";
import { workerAuthority, type WorkerRun } from "../../../crew/worker-authority";
import type { WorkerHandle } from "../../../crew/worker-ownership";
import { LOCAL_CODEX } from "../../../hooks/codex-scope";
import { launchTitle } from "../../../launch/title";
import { deliveryObservation, type DeliveryRead, type DeliveryRpc } from "../../support/runtime/codex/delivery-archive-native";
import { writerInstance } from "../../../runtime/codex/writer-instance";
import { readEntry } from "../../../runtime/codex/managed-entry-intent";
import { deliveryInput } from "../../support/runtime/codex/worker-start";
import { checkEmptyRoot, createWorkerRoot, nameWorker, sendWorkerTask, type WorkerStartRpc } from "../../../runtime/codex/worker-start-native";
import { sameSource } from "../../../runtime/identity";
import type { CrewSeed } from "./crew-setup";
import { observeCleanup, prepareCleanup, type CleanupHost, type Mode } from "./worker-cleanup";
import { followReceipt, receiptBinding, trialCapacity, type TrialHost, type WorkerReceipt } from "./worker-follow";

interface Host extends TrialHost {
  connect(): Promise<Result<{ start: WorkerStartRpc["request"]; read: DeliveryRpc; close(): void }>>;
}

export type Stage = "question" | "reply" | "reconnect" | "archive";

const hold = { ok: false, capacity: "hold", reason: "Receipt unverified. Preserve the fixture and any reservation. Do not retry." } as const;

async function waitForReply(handle: WorkerHandle, read: DeliveryRead, signal: AbortSignal) {
  while (!signal.aborted) {
    const reply = await read({ method: "thread/turns/list", threadId: handle.session.id, limit: 2, sortDirection: "desc" }, signal);
    if (!reply.ok || !isRecord(reply.value) || reply.value.nextCursor !== null
      || !Array.isArray(reply.value.data) || reply.value.data.length !== 1) return false;
    const [turn] = reply.value.data;
    if (!isRecord(turn) || turn.id !== handle.turn || turn.error != null) return false;
    if (turn.status === "completed") return true;
    if (turn.status !== "inProgress") return false;
    await Bun.sleep(500);
  }
  return false;
}

export function receiptPass(input: CrewSeed, stage: Stage, host: Host, receipt?: WorkerReceipt) {
  return workerPass(input, stage, { host, receipt });
}

// No cleanup stage exists on runInstalledWorkerReceipt. Use a controlled
// transport, a separate seed per mode and the matching question/reply pair.
export async function cleanupPass(input: CrewSeed, stage: "question" | "reply", mode: Mode, host: CleanupHost) {
  const timeout = AbortSignal.timeout(60_000);
  const signal = host.cancel ? AbortSignal.any([timeout, host.cancel]) : timeout;
  if (signal.aborted) return hold;
  const deadline = Promise.withResolvers<typeof hold>();
  const expired = () => deadline.resolve(hold);
  signal.addEventListener("abort", expired, { once: true });
  try {
    return await Promise.race([workerPass(input, stage, { host, mode, signal }), deadline.promise]);
  } finally { signal.removeEventListener("abort", expired); }
}

type Trial = { host: Host; receipt?: WorkerReceipt } | { host: CleanupHost; mode: Mode; signal: AbortSignal };

async function workerPass(input: CrewSeed, stage: Stage, trial: Trial) {
  try {
    const { host } = trial;
    const seed = structuredClone(input);
    const { cwd, root, request, generation } = seed;
    const { controller, runner, check } = host;
    const { owner, installation, selectionId, originalTurn, binding, delivery, peerBinding } = controller;
    const { revision, skill } = installation;
    const received = "mode" in trial ? undefined : structuredClone(trial.receipt);
    const follow = stage === "reconnect" || stage === "archive";
    if (follow !== !!received) return hold;
    const { common, owner: user } = check(seed, runner, received ? { state: "owned", handle: received.turn.handle } : undefined);
    const { assignment, target } = request.choices[0]!;
    const { path, branch, head } = assignment;
    if (!delivery || !binding || !peerBinding || !originalTurn || !selectionId || !sameSource(owner.session.source, LOCAL_CODEX)
      || !sameSource(installation.source, LOCAL_CODEX) || controller.cwd !== cwd || controller.common !== common
      || owner.user !== user || controller.originUrl !== assignment.base.url || controller.executionPath !== skill
      || skill !== join(installation.root, "skills/spec/SKILL.md") || !installation.root.startsWith(join(root, "catalog/plugins/cache") + "/"))
      return { ...hold, reason: "Cannot bind the installed skill, trial owner and active controller. Preserve any reservations." };
    if (stage === "reconnect" || stage === "archive") {
      if (!received || "mode" in trial) return hold;
      return await followReceipt(seed, stage, received, trial.host);
    }
    const cleanup = "mode" in trial ? prepareCleanup(seed, trial.mode, trial.host, trial.signal) : undefined;
    const requestText = cleanup?.request ?? "private worker receipt alpha 1";
    const answer = cleanup?.answer ?? "Yes, start one receipt-only worker";
    if (!controller.matchesRequest(requestText)
      || (stage === "question" ? selectionId !== originalTurn : stage !== "reply" || selectionId === originalTurn))
      return { ...hold, reason: "Verify the exact selected worker request and separate approval turn. Preserve any reservations." };

    const current: WorkerRun = { repository: common, run: request.spec, spec: request.spec, runner: user, generation, owner };
    const job = { machine: owner.machine, user, source: LOCAL_CODEX, revision, cwd: path, target };
    const digest = () => Bun.CryptoHasher.hash("sha256", JSON.stringify([seed, controller.owner, controller.originalTurn,
      controller.binding, controller.origin, controller.delivery, controller.installation, ...(cleanup?.binding ?? [])]), "hex");
    const key = digest();
    const question = [
      cleanup?.question ?? "Start one Codex worker for a receipt-only check of alpha phase 1?",
      JSON.stringify({ cwd: path, branch, head, skill, revision }),
      ...(cleanup ? [] : ["One reply only. No phase work, tools, publication, archive or slot release."]),
      "Reply exactly “" + answer + "” to approve this check.",
      (cleanup ? "Cleanup check " : "Receipt check ") + key,
    ].join("\n\n");
    const file = join(root, "worker-approval.json");
    const asked = JSON.stringify({ key, owner, originalTurn });
    const consumed = JSON.stringify({ key, owner, originalTurn, selectionId, peerBinding });
    let expected: ReservedWorker | undefined;
    const excluded = new Set([owner.session.id]);
    let refusal: { ok: false; capacity: "hold"; reason: string } = hold;
    const refresh = async () => {
      const result = await trialCapacity(seed, host, current, expected, false, excluded);
      if (result.ok) return result.value;
      refusal = result;
    };
    const bound = () => !cleanup || (cleanup.current() && digest() === key
      && controller.matchesRequest(requestText) && controller.selectionId === selectionId && controller.peerBinding === peerBinding);
    if (!await refresh() || !bound()) return refusal;
    if (stage === "question") {
      if (!createExclusive(file, asked, crypto.randomUUID()))
        return { ...hold, reason: "A trial approval record already exists. Keep the original question and any reservation." };
      return { ok: true, value: { kind: "question", question } } as const;
    }
    if (!controller.matchesQuestion(question) || !controller.matchesAnswer(answer)
      || readEntry(file) !== asked || !changeIfUnchanged(file, asked, consumed)) return hold;

    const approval = writerInstance(file);
    const approved = () => readEntry(file) === consumed && (!cleanup || (bound() && isDeepStrictEqual(approval, writerInstance(file))
      && controller.matchesQuestion(question) && controller.matchesAnswer(answer)));
    const ctx: ReservationContext = {
      ...current, projectDir: cwd, runner,
      refresh: workerAuthority(current, async sample => {
        const capacity = await refresh();
        if (!capacity || !approved()) return hold;
        return { ok: true, value: {
          sample, caller: controller.owner, current, state: "running", caps: { workers: 1, babysitters: 0 },
          selection: { request: job, specOwner: user }, coverage: "complete", ...capacity,
        } };
      }),
    };
    const reserved = await reserveWorker(ctx, job);
    if (!reserved.ok) return refusal;
    expected = reserved.value;
    const { reservation } = expected;
    if ("mode" in trial && !bound()) return hold;
    const opened = "mode" in trial ? await cleanup?.connect() : await trial.host.connect();
    if (!opened?.ok) return hold;
    const { start, read, close } = opened.value;
    try {
      const signal = "mode" in trial ? trial.signal : AbortSignal.timeout(60_000);
      const native = { rpc: { source: LOCAL_CODEX, request: start }, source: LOCAL_CODEX, cwd: path, signal };
      const name = launchTitle(target.spec, "execute", target.id);
      const task = cleanup?.input(reservation, skill) ?? deliveryInput(reservation, branch, head, installation);
      // Consume before creation. A lost response must never become a fresh slot.
      if (!(await recoverWorkerLaunch(ctx, expected)).ok) return refusal;
      expected = { state: "outcome-unknown", reservation };
      const session = await createWorkerRoot(native, [...excluded]);
      const created = { kind: "created", reservation, session } as const;
      if (!(await recoverWorkerLaunch(ctx, expected, created)).ok) return refusal;
      expected = { ...expected, session };
      await checkEmptyRoot(native, session.id);
      if (!(await recoverWorkerLaunch(ctx, expected)).ok) return refusal;
      await nameWorker(native, session.id, name);
      await checkEmptyRoot(native, session.id, name);
      if (!(await recoverWorkerLaunch(ctx, expected)).ok) return refusal;
      if (cleanup && (!approved() || !cleanup.arm(session.id))) return hold;
      const turn = await sendWorkerTask(native, session.id, name, task);
      const owned = await recoverWorkerLaunch(ctx, expected, { ...created, turn });
      if (!owned.ok || owned.value.capacity !== "hold" || owned.value.worker.state !== "owned") return refusal;
      expected = owned.value.worker;
      const { handle } = expected;
      const row = stateDirIn(common, "crew", "reservations.json");
      const instance = writerInstance(row);
      if (cleanup) {
        const capture = await cleanup.collect(handle, read);
        if (!capture || !await waitForReply(handle, read, signal)) return hold;
        const first = await observeCleanup(handle, task, capture, read, signal);
        if (!first || !cleanup.complete()) return hold;
        const result = await observeReservedWorker(ctx, expected, first.turn);
        if (!result.ok || result.value.kind !== "attention" || result.value.reason !== "missing owned completion evidence"
          || !isDeepStrictEqual(result.value.worker, expected)
          || !isDeepStrictEqual(first, await observeCleanup(handle, task, capture, read, signal))
          || !await refresh() || !approved() || !cleanup.complete() || !isDeepStrictEqual(instance, writerInstance(row))) return refusal;
        return { ok: true, value: { kind: "cleanup-observed", capacity: "hold", mode: cleanup.mode,
          itemId: capture.itemId, terminalId: capture.processId, turn: first.turn } } as const;
      }
      if (!await waitForReply(handle, read, signal)) return hold;
      const evidence = deliveryObservation(request, controller, handle, read, signal);
      const observed = await evidence.observe();
      if (!observed || signal.aborted) return hold;
      const history = await evidence.history(false, observed);
      if (!history) return hold;
      const result = await observeReservedWorker(ctx, expected, observed);
      if (!result.ok || result.value.kind !== "attention" || result.value.reason !== "process cleanup unverified"
        || !isDeepStrictEqual(result.value.worker, expected) || signal.aborted
        || history !== await evidence.history(false, observed)) return refusal;
      const value = { kind: "delivered", capacity: "hold", turn: observed, history, installation, assignment,
        owner, originalTurn, selectionId } as const;
      if (signal.aborted || readEntry(file) !== consumed || !isDeepStrictEqual(approval, writerInstance(file))
        || !isDeepStrictEqual(instance, writerInstance(row)) || !createExclusive(join(root, "worker-receipt.json"),
          receiptBinding(seed, host, value, instance), crypto.randomUUID())) return hold;
      return { ok: true, value } as const;
    } finally { close(); }
  } catch { return hold; }
}
