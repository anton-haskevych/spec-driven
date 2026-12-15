// Private, receipt-only follow-up. No launch or registered crew ports.
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../../claims/atomic-file";
import { isRecord } from "../../../core/frontmatter";
import { stateDirIn } from "../../../core/git";
import { parseJson } from "../../../core/json";
import type { Result } from "../../../core/result";
import type { Runner } from "../../../core/run";
import type { ReservedWorker } from "../../../crew/reservations-document";
import { workerAuthority, type WorkerRun } from "../../../crew/worker-authority";
import type { OwnedWorker } from "../../../crew/worker-ownership";
import { LOCAL_CODEX } from "../../../hooks/codex-scope";
import { launchTitle } from "../../../launch/title";
import { terminalWord } from "../../../launch/request";
import { checkOwnedDelivery, type Archived } from "../../support/runtime/codex/crew-delivery-archive";
import type { Controller } from "../../support/runtime/codex/crew-entry-control";
import { machineCapacity } from "../../support/runtime/codex/crew-registry-capacity";
import { validNative } from "../../support/runtime/codex/crew-registry-read";
import type { DeliveryReceipt, DeliveryRpc } from "../../support/runtime/codex/delivery-archive-native";
import type { NativeWorkspace } from "../../../runtime/codex/managed";
import { readProofFile } from "../../../runtime/codex/launch-witness";
import { readEntry } from "../../../runtime/codex/managed-entry-intent";
import { writerInstance } from "../../../runtime/codex/writer-instance";
import { sameSession, sameSource } from "../../../runtime/identity";
import { withWorkspaceLease, type VerifyLease } from "../../../workspaces/coordination";
import type { checkWorkerSeed, CrewSeed } from "./crew-setup";

export type WorkerReceipt = DeliveryReceipt & {
  history: string;
  originalTurn: string;
  selectionId: string;
};
export interface TrialHost {
  controller: Controller;
  runner: Runner;
  check(...args: Parameters<typeof checkWorkerSeed>): { common: string; owner: string };
  workspace(): Promise<Result<NativeWorkspace>>;
  daemon: string[];
}

const hold = { ok: false, capacity: "hold", reason: "Worker evidence changed. Preserve the trial and reservation." } as const;
const blocked = (reason: string) => ({ ...hold, reason: reason + " Preserve any reservations." });
const answer = "Yes, archive this receipt-only worker";
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export async function trialCapacity(seed: CrewSeed, host: TrialHost, current: WorkerRun, expected?: ReservedWorker,
  archived = false, excluded?: Set<string>) {
  const { runner, controller } = host;
  const { owner } = current;
  const { cwd, request } = seed;
  const { path } = request.choices[0]!.assignment;
  const live = await host.workspace().catch(() => undefined);
  if (!live?.ok || live.value.snapshot.coverage.length !== 2 || live.value.snapshot.coverage.some(row => row.state !== "complete"))
    return blocked("Native session coverage incomplete. Verify both local session readers and the active controller checkout.");
  if (!validNative(live.value, owner.session, cwd))
    return blocked("Cannot bind the active controller to this checkout. Verify the original busy root and complete session coverage.");
  if (!await controller.current().catch(() => false))
    return blocked("Controller selection changed or unavailable. Verify the original turn, daemon and installed catalog for both checkouts.");
  try { host.check(seed, runner, expected); }
  catch { return blocked("Trial state changed. Check the Git layout, marker, owner and original reservation."); }
  const rows = live.value.snapshot.sessions;
  if (expected && "handle" in expected) {
    const { session, reservation: { target } } = expected.handle;
    const row = rows.find(s => sameSession(s.ref, session));
    if (rows.some(s => (s.parent && sameSession(s.parent, session)) || (s.continuation && sameSession(s.continuation, session)))
      || (archived ? !!row : !row || row.cwd !== path || row.status !== "idle" || row.attention
        || row.name !== launchTitle(target.spec, "execute", target.id)))
      return blocked("Worker session binding changed. Verify the exact checkout, worker activity and child sessions.");
  }
  if (excluded) for (const { ref } of rows) if (sameSource(ref.source, LOCAL_CODEX)) excluded.add(ref.id);
  const result = machineCapacity(current, live.value, [cwd, path], runner);
  return result.ok ? result : { ...hold, reason: result.reason };
}

export function receiptBinding(seed: CrewSeed, host: TrialHost, receipt: WorkerReceipt, instance: string[]) {
  const { owner, installation, origin, delivery } = host.controller;
  const approval = join(seed.root, "worker-approval.json");
  const key = digest([seed, owner, installation, origin, delivery, host.daemon,
    readEntry(approval), writerInstance(approval), instance, receipt]);
  return JSON.stringify({ key, receipt });
}

export function installedReceipt(seed: CrewSeed, controller: Controller, handle: OwnedWorker["handle"]) {
  const saved = parseJson(readProofFile(join(seed.root, "worker-receipt.json")) ?? "");
  const approval = parseJson(readProofFile(join(seed.root, "worker-approval.json")) ?? "");
  if (!isRecord(saved) || !isRecord(saved.receipt) || !isRecord(approval) || !isRecord(saved.receipt.turn)
    || !isRecord(saved.receipt.turn.singleReply)) return;
  const { history, originalTurn, selectionId } = saved.receipt;
  const { inputId, finalId } = saved.receipt.turn.singleReply;
  const token = (id: unknown): id is string => typeof id === "string" && terminalWord(id) && id === id.trim();
  if (typeof history !== "string" || !/^[a-f0-9]{64}$/.test(history) || !token(originalTurn) || !token(selectionId)
    || originalTurn === selectionId || !token(inputId) || !token(finalId) || inputId === finalId
    || approval.originalTurn !== originalTurn || approval.selectionId !== selectionId
    || !isDeepStrictEqual(approval.owner, controller.owner)) return;
  const turn = { handle, newestTurn: handle.turn, activity: "completed", children: {
    yielded: "clear", foreground: "unknown", descendants: "unknown",
  }, report: handle.reservation.launchKey, actionCount: 0, singleReply: { inputId, finalId } } as const;
  const receipt = { kind: "delivered", capacity: "hold", turn, history, installation: controller.installation,
    assignment: seed.request.choices[0]!.assignment, owner: controller.owner, originalTurn, selectionId } as const;
  if (isDeepStrictEqual(receipt, saved.receipt)) return receipt;
}

export async function followReceipt(seed: CrewSeed, stage: "reconnect" | "archive", received: WorkerReceipt,
  host: TrialHost & { connect(): Promise<Result<{ read: DeliveryRpc; close(): void }>> }) {
  const { controller, runner } = host;
  const { owner, installation, common, binding, selectionId, originalTurn, peerBinding } = controller;
  const { request, cwd, generation, root } = seed;
  const { handle } = received.turn;
  const { reservation, session } = handle;
  const { target, assignment } = request.choices[0]!;
  const { path } = assignment;
  const observing = stage === "reconnect";
  const earlier = [received.originalTurn, received.selectionId];
  if (received.kind !== "delivered" || received.capacity !== "hold" || !received.history
    || !controller.matchesRequest("private worker reconnect alpha 1") || earlier.includes(originalTurn)
    || earlier.includes(selectionId) || observing !== (selectionId === originalTurn)
    || !sameSource(session.source, LOCAL_CODEX) || sameSession(session, owner.session)
    || reservation.machine !== owner.machine || reservation.user !== owner.user || reservation.cwd !== path
    || reservation.repository !== common || reservation.run !== request.spec || reservation.generation !== generation
    || reservation.revision !== installation.revision || !isDeepStrictEqual(reservation.target, target)) return hold;

  const file = stateDirIn(common, "crew", "reservations.json");
  const instance = writerInstance(file);
  const proof = join(root, "worker-receipt.json");
  const key = receiptBinding(seed, host, received, instance);
  if (readProofFile(proof) !== key) return hold;
  const pinned = writerInstance(proof);
  const prompt = join(root, "worker-archive.json");
  const asked = digest([key, pinned, binding, originalTurn]);
  const question = [
    "Archive this verified receipt-only Codex worker and release its trial slot?",
    JSON.stringify({ thread: session.id, turn: handle.turn, cwd: path, revision: installation.revision }),
    "Reply exactly “" + answer + "” to approve. No phase work or further launch.",
    "Archive check " + asked,
  ].join("\n\n");
  const promptText = JSON.stringify({ asked });
  const initial = observing && readEntry(prompt) === undefined;
  const promptInstance = initial ? undefined : writerInstance(prompt);
  const approved = () => controller.binding === binding && controller.originalTurn === originalTurn
    && controller.selectionId === selectionId && controller.peerBinding === peerBinding
    && controller.matchesRequest("private worker reconnect alpha 1")
    && (initial ? readEntry(prompt) === undefined : readProofFile(prompt) === promptText
      && isDeepStrictEqual(promptInstance, writerInstance(prompt))
      && (observing || (controller.matchesQuestion(question) && controller.matchesAnswer(answer))));
  const signal = AbortSignal.timeout(60_000);
  const bound = () => !signal.aborted && key === receiptBinding(seed, host, received, instance)
    && readProofFile(proof) === key && isDeepStrictEqual(pinned, writerInstance(proof)) && approved();
  if (!bound()) return hold;
  const current = { repository: common, run: request.spec, spec: request.spec, runner: owner.user, generation, owner };
  let capacityFailure: ReturnType<typeof blocked> | undefined;
  async function authorize(verify: VerifyLease, worker: OwnedWorker, archived: boolean) {
    const refresh = workerAuthority(current, async sample => {
      const capacity = await trialCapacity(seed, host, current, worker, archived);
      if (!capacity.ok) {
        capacityFailure = capacity;
        return capacity;
      }
      return { ok: true, value: { sample, caller: controller.owner, current, state: "running",
        caps: { workers: 1, babysitters: 0 }, coverage: "complete", ...capacity.value } };
    });
    return (await refresh(verify)).ok;
  }
  const result = await withWorkspaceLease<DeliveryReceipt | Archived>(cwd, runner, async verify => {
    if (!bound() || !verify().ok) return hold;
    const opened = await host.connect();
    if (!opened.ok) return hold;
    try {
      return await checkOwnedDelivery(request, observing ? "observe" : received, {
        controller, rpc: opened.value.read, start: { file, handle, instance }, signal, verify, bound,
        history: received.history, approvalCurrent: approved, authorize: (worker, archived) => authorize(verify, worker, archived),
      });
    } finally { opened.value.close(); }
  });
  if (!result.ok) return capacityFailure ?? hold;
  if (result.value.kind === "archived") return { ok: true, value: result.value } as const;
  if (!observing || !isDeepStrictEqual(result.value.turn, received.turn) || !bound()
    || !isDeepStrictEqual(instance, writerInstance(file)) || (initial && !createExclusive(prompt, promptText, crypto.randomUUID()))) return hold;
  return { ok: true, value: { kind: "reconnected", capacity: "hold", turn: result.value.turn, question } } as const;
}
