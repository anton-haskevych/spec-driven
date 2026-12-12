import { isDeepStrictEqual } from "node:util";
import type { Reservation } from "../../claims/managed";
import { managedOwnership, previewOwnership, type OwnershipDeps } from "../../commands/managed-ownership";
import { managedPickup, type Pickup, type PickupConfirmation } from "../../commands/managed-pickup";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
import { managedSync, type SyncRequest } from "../../commands/managed-sync";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { recordViewOf } from "../../record/read";
import { sameSession } from "../identity";
import { verifyWriter } from "../writer-contract";
import { inspectCandidate } from "./candidate";
import { managedReaders } from "./managed";
import type { ManagedEntryRequest, ManagedEntryResult } from "./managed-entry";
import { takeEntryClaim, type Attempt } from "./managed-entry-claim";
import { validOperation, type EntryOperation } from "./managed-entry-intent";
import { installedPair } from "./ownership-entry";
import { beginSync, finishSync, pinnedClaims } from "./sync-entry-intent";

export type SyncEntryResult = Result<{ kind: "reorient"; target: PickupTarget }> & {
  stage?: "claim" | "sync" | "release" | "receipt";
  partialClaim?: Reservation;
  publishedHead?: string;
};

const invalid = { ok: false, reason: "sync requires this session's exact sync-required resume orientation" } as const;
const interrupted = { ok: false, reason: "sync interrupted, reconcile the claim and local and origin tips before continuing" } as const;

export interface SyncEvidence {
  kind: "sync";
  syncPin: PickupConfirmation & { attempt: string };
  digest: string;
}

type SyncPrior = ManagedEntryResult | { ok: true; value: SyncEvidence; partialClaim?: never };

export function syncEvidence(value: Pickup | SyncEvidence): SyncEvidence | undefined {
  if (value.kind === "sync") return value;
  if (value.kind !== "orientation" || !value.syncRequired || !value.syncPin || !value.note
    || value.confirmation !== undefined) return;
  const body = JSON.stringify([value.note, value.title, value.syncRequired]);
  return { kind: "sync", syncPin: value.syncPin, digest: Bun.CryptoHasher.hash("sha256", body, "hex") };
}

export async function syncEntry(
  cwd: string, operation: EntryOperation, result: SyncPrior, deps: OwnershipDeps,
): Promise<SyncEntryResult> {
  const partial: Pick<SyncEntryResult, "stage" | "partialClaim" | "publishedHead"> = {};
  try {
    const { op, prior } = structuredClone({ op: operation, prior: result });
    if (!prior.ok) return prior;
    if (prior.partialClaim) return { ...invalid, partialClaim: prior.partialClaim };
    const proof = syncEvidence(prior.value);
    if (!validOperation(op) || op.action !== "resume" || op.target.docs !== "main" || op.target.fresh !== undefined
      || !proof) return invalid;
    const { syncPin } = proof;
    const { target } = op;
    const { spec, phase, defaultBranch, head } = target;
    const { attempt, main, recordHead, plan, originKey } = syncPin;
    if (!attempt || !isDeepStrictEqual(syncPin, {
      ...target, cwd, own: deps.own, holder: deps.holder, attempt, main, recordHead, plan, originKey,
    })) return invalid;
    let view: Attempt["view"];
    const fresh = await managedPickup(cwd, { ...target, mode: "resume" }, deps, (_pickup, _plan, inputs) => {
      view = recordViewOf(inputs.plans.record);
    });
    if (!fresh.ok) return fresh;
    const live = syncEvidence(fresh.value);
    const { note } = fresh.value;
    if (!note || !live || !isDeepStrictEqual({ ...live.syncPin, attempt }, syncPin)
      || live.digest !== proof.digest) return invalid;
    const source: SyncRequest["plan"] | undefined = plan === "files" ? { kind: plan }
      : recordHead ? { kind: plan, recordHead } : undefined;
    if (!source) return invalid;

    const saved = await beginSync(cwd, op, syncPin, deps, view);
    if (!saved.ok) return saved;
    const intent = saved.value;
    const claims = pinnedClaims(deps, syncPin, intent, view);
    partial.stage = "claim";
    const taken = await takeEntryClaim({ cwd, target, tips: { main, record: recordHead }, view, claims, intent });
    if (!taken.ok) return { ...taken, ...partial, reason: "reconcile the temporary claim. " + taken.reason };
    const expected = taken.value;
    partial.partialClaim = expected;
    partial.stage = "sync";
    const request: SyncRequest = { spec, phase, defaultBranch, head, main, note, docs: "main", plan: source, expected };
    const synced = await managedSync(cwd, request, claims);
    if (!synced.ok) return { ...synced, ...partial };

    partial.stage = "release";
    partial.publishedHead = synced.value;
    const release = pinnedClaims(deps, syncPin, intent, view, { ...request, head: synced.value });
    const preview = await previewOwnership(cwd, { action: "release", spec, phase }, release);
    if (!preview.ok) return { ...preview, ...partial };
    if (!isDeepStrictEqual(preview.value, expected)) return { ...interrupted, ...partial };
    const released = await managedOwnership(cwd, { action: "release", spec, phase, expected: preview.value }, release);
    if (!released.ok) return { ...released, ...partial };
    if (released.value !== "released") return { ...interrupted, ...partial };

    delete partial.partialClaim;
    partial.stage = "receipt";
    const next = { ...target, head: synced.value };
    const finished = await finishSync(cwd, intent, next, release);
    if (!finished.ok) return { ...finished, ...partial };
    return { ok: true, value: { kind: "reorient", target: next } };
  } catch { return { ...interrupted, ...partial }; }
}

export async function runSyncEntry(input: ManagedEntryRequest, result: SyncPrior, readers = managedReaders): Promise<SyncEntryResult> {
  try {
    const { request, prior } = structuredClone({ request: input, prior: result });
    const { cwd, runtime, operation } = request;
    if (!prior.ok) return prior;
    if (prior.partialClaim) return { ...invalid, partialClaim: prior.partialClaim };
    if (!validOperation(operation) || operation.action !== "resume" || !syncEvidence(prior.value)) return invalid;
    const pair = installedPair(request);
    if (!pair.ok) return pair;
    const native = await readers(cwd, runtime);
    if (!native.ok) return native;
    const { own, holder, read } = native.value;
    if (request.expectedOwn && !sameSession(request.expectedOwn, own)) return invalid;
    const writer = { projectDir: cwd, runner: systemRunner, own, installations: pair.value, inspectCandidate };
    return await syncEntry(cwd, operation, prior, {
      own, holder, read, runner: systemRunner, now: () => new Date().toISOString(),
      verifyWriter: (verifyLease) => verifyWriter({ ...writer, verifyLease }, operation.generation),
    });
  } catch { return interrupted; }
}
