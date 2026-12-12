import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { sameSession } from "../identity";
import { withManagedEdit, type EditDeps, type EditEffect } from "../managed-edit";
import { inspectCandidate } from "./candidate";
import { editProof, type EntryReceipt } from "./entry-success";
import { managedReaders } from "./managed";
import type { ManagedEntryRequest, ManagedEntryResult } from "./managed-entry";
import { validOperation, type EntryOperation } from "./managed-entry-intent";
import { installedPair } from "./ownership-entry";

type EntryEvidence = ManagedEntryResult | EntryReceipt;
const incomplete = { ok: false, reason: "successful shared execution entry required before editing" } as const;
const changed = { ok: false, reason: "shared edit evidence changed, preserve local work and reconcile this session's handoff" } as const;

function successful(result: EntryEvidence) {
  if ("ok" in result) {
    if (!result.ok || result.value.kind !== "ready" || result.partialClaim || !result.value.receipt) return;
    return { receipt: result.value.receipt, direct: result.value };
  }
  if (result.schema === 1) return { receipt: result, direct: undefined };
}

export async function managedEdit(
  cwd: string, operation: EntryOperation, result: EntryEvidence, deps: EditDeps, effect: EditEffect,
): Promise<Result<true>> {
  try {
    const evidence = successful(result);
    if (!evidence) return incomplete;
    const { op, receipt, direct } = structuredClone({ op: operation, ...evidence });
    if (!validOperation(op) || op.action === "resume" || (direct && direct.mode !== (op.action === "execute" ? "execute" : "resume")))
      return incomplete;
    const proof = editProof(cwd, op, receipt, deps, direct);
    if (!proof) return changed;
    return await withManagedEdit(cwd, op, proof, deps, proof.current, effect);
  } catch { return changed; }
}

export async function runManagedEdit(
  input: ManagedEntryRequest, result: EntryEvidence, effect: EditEffect, readers = managedReaders,
): Promise<Result<true>> {
  try {
    if (!successful(result)) return incomplete;
    const { request, entry } = structuredClone({ request: input, entry: result });
    const pair = installedPair(request);
    if (!pair.ok) return pair;
    const native = await readers(request.cwd, request.runtime);
    if (!native.ok) return native;
    if (request.expectedOwn && !sameSession(request.expectedOwn, native.value.own)) return changed;
    return await managedEdit(request.cwd, request.operation, entry, {
      ...native.value, runner: systemRunner, installations: pair.value, inspectCandidate, now: () => new Date().toISOString(),
    }, effect);
  } catch { return changed; }
}
