import { validClaimSha } from "../../claims/remote-documents";
import { isRecord } from "../../core/frontmatter";
import { gitAt } from "../../core/git";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { recordViewOf } from "../../record/read";
import { hasUncommittedChanges } from "../../trees/uncommitted";
import { sameSession } from "../identity";
import { withManagedEdit, type EditDeps } from "../managed-edit";
import type { SessionRef } from "../sessions";
import { inspectCandidate } from "./candidate";
import { editProof, entryBinding, type EntryReceipt } from "./entry-success";
import { managedReaders } from "./managed";
import type { ManagedEntryRequest } from "./managed-entry";
import { entryFile, pendingIntent, readEntry, successFile, validOperation, type EntryOperation } from "./managed-entry-intent";
import { installedPair } from "./ownership-entry";

const changed = { ok: false, reason: "cannot verify the original successful entry, preserve work and reconcile ownership" } as const;

export function originalProof<T extends Pick<EditDeps, "own" | "holder" | "runner">>(cwd: string, op: EntryOperation, deps: T) {
  const path = entryFile(gitAt(cwd, deps.runner), deps.own, op.target);
  if (!path.ok) return;
  const intent = readEntry(path.value);
  const file = successFile(path.value);
  const text = readEntry(file);
  if (!intent || !text) return;
  const saved = parseJson(text);
  if (!isRecord(saved) || saved.schema !== 2) return;
  const { nonce, claim, pickup, board } = saved;
  if (typeof nonce !== "string" || !nonce || typeof claim !== "string" || typeof pickup !== "string"
    || typeof board !== "string" || !(board === "branch" || board === "board-off" || validClaimSha(board))) return;
  const receipt: EntryReceipt = {
    schema: 1, nonce, binding: entryBinding(cwd, op, deps, intent), claim, pickup,
    registration: board === "branch" || board === "board-off" ? { kind: "skipped", reason: board } : { kind: "registered", sha: board },
  };
  const proof = editProof(cwd, op, receipt, deps);
  if (!proof) return;
  return { receipt, proof, current: () => pendingIntent({ file, text }) && proof.current() };
}

export async function recoverManagedEntry(cwd: string, input: EntryOperation, deps: EditDeps): Promise<Result<EntryReceipt>> {
  try {
    const op = structuredClone(input);
    if (!validOperation(op) || op.action === "resume") return changed;
    const original = originalProof(cwd, op, deps);
    if (!original) return changed;
    const { receipt, proof, current } = original;
    const { target } = op;
    const checked = await withManagedEdit(cwd, op, proof, {
      ...deps,
      async read() {
        const fresh = await deps.read();
        if (!fresh.ok) return fresh;
        const inputs = fresh.value;
        const caller = inputs.snapshot.sessions.find(({ ref }) => sameSession(ref, deps.own));
        const head = inputs.worktrees.find((tree) => tree.path === cwd)?.head;
        const tip = recordViewOf(inputs.plans.record)?.tip;
        const { registration } = receipt;
        if (caller?.status !== "busy" || caller.attention || caller.parent || caller.continuation || head !== target.head
          || (op.action === "confirm" && op.confirmation.main !== inputs.base.sha)
          || (target.fresh && target.head !== inputs.base.sha)
          || (registration.kind === "registered" && (tip?.kind !== "at" || tip.sha !== registration.sha))) return changed;
        return fresh;
      },
    }, current, () => !hasUncommittedChanges(cwd, deps.runner) && current() ? { ok: true, value: true } : changed);
    return checked.ok ? { ok: true, value: receipt } : checked;
  } catch { return changed; }
}

export async function runManagedEntryRecovery(
  input: ManagedEntryRequest & { expectedOwn: SessionRef },
): Promise<Result<EntryReceipt>> {
  try {
    const request = structuredClone(input);
    const { expectedOwn, operation, cwd, runtime } = request;
    if (!expectedOwn || !validOperation(operation) || operation.action === "resume") return changed;
    const pair = installedPair(request);
    if (!pair.ok) return pair;
    const native = await managedReaders(cwd, runtime);
    if (!native.ok) return native;
    if (!sameSession(expectedOwn, native.value.own)) return changed;
    return await recoverManagedEntry(cwd, operation, {
      ...native.value, runner: systemRunner, installations: pair.value, inspectCandidate, now: () => new Date().toISOString(),
    });
  } catch { return changed; }
}
