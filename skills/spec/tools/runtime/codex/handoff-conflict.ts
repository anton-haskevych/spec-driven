import { committedDocuments } from "../../commands/managed-pickup";
import { pendingSpecDocs } from "../../publish/snapshot";
import { inspectCandidate } from "./candidate";
import { cycleReaders } from "./cycle-readers";
import type { ManagedInvocation } from "./managed-invocation";
import { nativeEntry } from "./native-execute-entry";
import { continuePhase, type PhaseBinding } from "./phase-binding";
import { resolveSyncEntry } from "./sync-entry";

type Handoff = Extract<ManagedInvocation, { action: "handoff" | "confirm-handoff" }>;
type Bound = Extract<Awaited<ReturnType<typeof continuePhase>>, { ok: true }>["value"];
const blocked = { ok: false, status: "blocked", reason: "Verify the original handoff request and separate local resolution decision." } as const;
const reconcile = { ok: false, status: "reconcile", reason: "Keep the claim and local edits. Inspect local phase status before continuing." } as const;

async function resolveConflict(bound: Bound, draft?: string) {
  const { base, git, selection, captured, sessions, runner, readHost, current, installations } = bound;
  const held = nativeEntry(bound);
  if (!held) return blocked;
  const { cwd, executionPath, target: { head } } = base;
  const request = { action: "handoff", executionPath, target: held.target } as const;
  const readers = cycleReaders({ ...bound, request }, { native: sessions, runner, readHost, current });
  const guarded = await readers(cwd, "codex");
  if (!guarded.ok) return reconcile;
  const read = await guarded.value.read();
  if (!read.ok || read.value.plans.isJoined(held.target.spec) !== (held.plan.kind === "joined")) return reconcile;
  const main = read.value.base.sha;
  const pending = pendingSpecDocs(git, main);
  if (!pending.ok || pending.value.deleted.length || pending.value.publish.length !== 1) return reconcile;
  const path = pending.value.publish[0]!;
  const text = draft ?? committedDocuments(git, cwd, head, [path])?.get(path);
  if (!text) return reconcile;
  const turn = {
    selection, current, unchanged: bound.unchanged, binding: captured.binding,
    originalTurn: captured.originalTurn, replyTo: captured.replyTo,
    cwd: () => captured.cwd(), completed: (id: string) => captured.completed(id),
    matchesRequest: (input: string) => captured.matchesRequest(input),
    matchesQuestion: (input: string) => captured.matchesQuestion(input),
    matchesAnswer: (input: string) => captured.matchesAnswer(input),
  };
  const deps = { ...guarded.value, runner, installations, inspectCandidate, now: () => new Date().toISOString() };
  const result = await resolveSyncEntry(held.op, { head, main, path, text }, turn, deps);
  if (!result.ok) return { ...reconcile, reason: result.reason };
  if (result.value.kind === "question")
    return { ok: true, value: { kind: "resolution", plan: held.plan.kind, question: result.value.question } } as const;
  const message = "Resolution saved locally. Keep the claim. Publication and release require separate decisions.";
  return { ok: true, value: { ...result.value, kind: "resolved-local", message } } as const;
}

export async function handoffConflict(step: Handoff, port: PhaseBinding) {
  const reply = step.action === "confirm-handoff";
  if (step.note !== undefined || reply !== (port.selectionId !== port.originalTurn)
    || port.replyTo !== (reply ? port.originalTurn : undefined)
    || !port.matchesRequest("handoff " + step.spec + " " + step.phase)) return blocked;
  const bound = await continuePhase(port, step, "handoff");
  return bound.ok ? resolveConflict(bound.value, step.resolution) : blocked;
}
