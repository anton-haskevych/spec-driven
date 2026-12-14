import { isDeepStrictEqual } from "node:util";
import type { Reservation } from "../../claims/managed";
import { claimOriginKey } from "../../claims/managed-store";
import { managedOwnership, previewOwnership, type OwnershipDeps } from "../../commands/managed-ownership";
import { managedPickup, type Pickup, type PickupConfirmation } from "../../commands/managed-pickup";
import { freshNotes, notesAbsent, type FreshNotes } from "../../commands/managed-pickup-fresh";
import type { PickupTarget } from "../../commands/managed-pickup-plan";
import { resolveManagedSync, managedSync, type SyncRequest } from "../../commands/managed-sync";
import { gitAt, gitCommonDir } from "../../core/git";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import type { DocsConflict } from "../../publish/managed-sync";
import { recordViewOf } from "../../record/read";
import { sameSession } from "../identity";
import type { EditDeps } from "../managed-edit";
import { verifyWriter } from "../writer-contract";
import { inspectCandidate } from "./candidate";
import { originalProof } from "./entry-recovery";
import { previousTurn, turnToken } from "./entry-success";
import { managedReaders } from "./managed";
import type { ManagedEntryRequest, ManagedEntryResult } from "./managed-entry";
import { takeEntryClaim, type Attempt } from "./managed-entry-claim";
import { entryFile, readEntry, validOperation, type EntryOperation } from "./managed-entry-intent";
import { installedPair } from "./ownership-entry";
import { beginSync, finishSync, pinnedClaims } from "./sync-entry-intent";
import type { WriterPair } from "./writer-pair";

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
  if (value.kind !== "orientation" || !value.syncRequired || !value.syncPin || (!value.note && !value.after)
    || value.confirmation !== undefined) return;
  const body = JSON.stringify([value.note ?? value.after, value.title, value.syncRequired]);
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
    if (!validOperation(op) || op.action !== "resume" || op.target.docs !== "main"
      || !proof) return invalid;
    const { syncPin } = proof;
    const { target } = op;
    const { spec, phase, defaultBranch, head } = target;
    const { attempt, main, recordHead, plan, originKey } = syncPin;
    if (!attempt || !isDeepStrictEqual(syncPin, {
      ...target, cwd, own: deps.own, holder: deps.holder, attempt, main, recordHead, plan, originKey,
    })) return invalid;
    let view: Attempt["view"];
    let notes: FreshNotes | undefined;
    const fresh = await managedPickup(cwd, { ...target, mode: "resume" }, deps, (pickup, { state, phase }, inputs) => {
      view = recordViewOf(inputs.plans.record);
      if (pickup.after) notes = freshNotes(state.spec.dir, phase);
    });
    if (!fresh.ok) return fresh;
    const live = syncEvidence(fresh.value);
    const { note, after } = fresh.value;
    if ((target.fresh ? !after || !notes : !note) || !live || !isDeepStrictEqual({ ...live.syncPin, attempt }, syncPin)
      || live.digest !== proof.digest) return invalid;
    const source: SyncRequest["plan"] | undefined = plan === "files" ? { kind: plan }
      : recordHead ? { kind: plan, recordHead } : undefined;
    if (!source) return invalid;

    const saved = await beginSync(cwd, op, syncPin, deps, view);
    if (!saved.ok) return saved;
    const intent = saved.value;
    const guarded: OwnershipDeps = notes ? { ...deps, verifyWriter: verify =>
      notesAbsent(notes!) ? deps.verifyWriter(verify) : invalid } : deps;
    const claims = pinnedClaims(guarded, syncPin, intent, view);
    partial.stage = "claim";
    const taken = await takeEntryClaim({ cwd, target, tips: { main, record: recordHead }, view, claims, intent, notes });
    if (!taken.ok) return { ...taken, ...partial, reason: "reconcile the temporary claim. " + taken.reason };
    const expected = taken.value;
    partial.partialClaim = expected;
    partial.stage = "sync";
    const request: SyncRequest = { spec, phase, defaultBranch, head, main, note: note ?? null, docs: "main", plan: source, expected };
    const synced = await managedSync(cwd, request, claims, after);
    if (!synced.ok) return { ...synced, ...partial };

    partial.stage = "release";
    partial.publishedHead = synced.value;
    const release = pinnedClaims(guarded, syncPin, intent, view, { ...request, head: synced.value });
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

export interface ResolutionTurn {
  selection: WriterPair & { selectionId: string };
  originalTurn: string;
  replyTo?: string;
  binding: string;
  cwd(): string;
  completed(turn: string): Promise<boolean>;
  current(): Promise<boolean>;
  unchanged(): boolean;
  matchesRequest(text: string): boolean;
  matchesQuestion(text: string): boolean;
  matchesAnswer(text: string): boolean;
}

const refused = { ok: false, reason: "Keep local work and the claim. Verify the completed entry and separate resolution reply." } as const;

function resolutionActor(turn: ResolutionTurn, op: EntryOperation, deps: EditDeps) {
  const { selection, originalTurn, replyTo, binding } = structuredClone({
    selection: turn.selection, originalTurn: turn.originalTurn, replyTo: turn.replyTo, binding: turn.binding,
  });
  const { cwd, own, selectionId } = selection;
  const { target, generation } = op;
  const holder = structuredClone(deps.holder);
  const git = gitAt(cwd, deps.runner);
  const file = entryFile(git, own, target);
  const common = gitCommonDir(git);
  const origin = claimOriginKey(git);
  if (!file.ok || !common.ok || !origin.ok || !origin.value || selection.runtime !== "codex" || own.source.runtime !== "codex"
    || !binding || !turnToken(selectionId) || !turnToken(originalTurn) || !sameSession(own, deps.own)
    || !deps.installations.some(i => i.candidate.root === selection.codexRoot && i.candidate.revision === selection.revision
      && isDeepStrictEqual(i.source, own.source))
    || !deps.installations.some(i => i.source.runtime === "claude" && i.candidate.root === selection.claudeRoot
      && i.candidate.revision === selection.revision)) return;
  const entry = originalProof(cwd, op, deps);
  if (!entry?.current()) return;
  const request = { target, generation, receipt: entry.receipt, action: "handoff" } as const;
  const scope = { selection, holder, common: common.value, request };
  const ready = () => previousTurn(scope, file.value, readEntry(file.value + ".installed"));
  const prior = ready();
  if (!prior || prior === selectionId || prior === originalTurn) return;
  const current = () => turn.unchanged() && turn.cwd() === cwd && turn.binding === binding && turn.originalTurn === originalTurn
    && turn.replyTo === replyTo && isDeepStrictEqual(turn.selection, selection) && isDeepStrictEqual(deps.holder, holder)
    && sameSession(deps.own, own) && isDeepStrictEqual(gitCommonDir(git), common) && isDeepStrictEqual(claimOriginKey(git), origin)
    && readEntry(file.value + ".handoff") === undefined && entry.current() && ready() === prior
    && turn.matchesRequest("handoff " + target.spec + " " + target.phase);
  const refresh = async () => current() && await turn.completed(prior) && await turn.current() && current();
  const approved = (question: string) => turn.matchesQuestion(question) && turn.matchesAnswer("Yes, resolve locally");
  const key = JSON.stringify([binding, originalTurn, prior, entry.receipt, origin.value, holder, common.value]);
  return { cwd, proof: entry.proof, current, refresh, approved, binding: key };
}

export async function resolveSyncEntry(
  operation: EntryOperation, input: Omit<DocsConflict, "target">, turn: ResolutionTurn, deps: EditDeps,
) {
  try {
    const { op, change } = structuredClone({ op: operation, change: input });
    if (!validOperation(op) || op.action === "resume" || op.target.fresh) return refused;
    const { head, main, path, text } = change;
    if (!isDeepStrictEqual(change, { head, main, path, text })) return refused;
    const stage = turn.selection.selectionId === turn.originalTurn ? "question" : "reply";
    if (turn.replyTo !== (stage === "reply" ? turn.originalTurn : undefined)) return refused;
    const actor = resolutionActor(turn, op, deps);
    if (!actor || !await actor.refresh()) return refused;
    const request = { ...change, target: op.target };
    return await resolveManagedSync({ ...actor, generation: op.generation, request, deps }, stage);
  } catch { return refused; }
}
