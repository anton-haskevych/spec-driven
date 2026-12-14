import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { listOutbox, outboxDir } from "../../record/outbox";
import { readEntry } from "./managed-entry-intent";
import { pendingProgress, recoverProgress } from "./paired-board-recovery";
import type { PhaseHandoff } from "./handoff-binding";
import { inspectPhaseNote, recoverPhaseNote, type PhaseNoteWriter } from "./phase-note";
import { retainedNote } from "./phase-note-receipt";

const hold = { ok: false, status: "reconcile", reason: "Preserve the queued note and claim. Verify the original author and board." } as const;
const answer = "Yes, reconcile the saved note";

export async function reconcileNote(s: PhaseHandoff, writer: PhaseNoteWriter, note: string, reply: boolean) {
  const { common, selection, deps: { own, holder }, generation, target: { spec, phase }, executionPath } = s;
  const entries = listOutbox(outboxDir(common), [own.source]);
  if (!entries.length) return;
  const args = entries[0]?.args;
  if (!isRecord(args) || !isRecord(args.operation) || typeof args.operation.phaseVersion !== "string") return hold;
  const observed = await inspectPhaseNote(writer, "reconcile");
  if (!observed) return hold;
  const { scope, view, board, main } = observed;
  const operation = { action: "note", spec, phase, generation, expected: scope.expected, phaseVersion: args.operation.phaseVersion, note } as const;
  const progress = { ...selection, common, holder, executionPath, operation };
  const pending = pendingProgress(progress, "reconcile");
  if (!pending) return hold;
  const saved = recoverPhaseNote(scope, view, note, pending);
  const proof = saved && retainedNote(scope, saved.handoff, pending);
  if (!proof || !proof.intact() || proof.head !== s.head || !isDeepStrictEqual(proof.attempt, pending.scope.attempt)) return hold;
  const question = s.scoped ? undefined : recoveryQuestion(note, board, [writer.binding, main, board, pending.text]);
  if (question && !reply) return { ok: true, value: { kind: "note-question", plan: "joined", question } } as const;
  const current = () => (!question || (writer.matchesQuestion(question) && writer.matchesAnswer(answer)))
    && writer.unchanged() && proof.intact() && readEntry(s.marker) === undefined;
  if (!current() || !await writer.current()) return hold;
  const result = await recoverProgress(progress, writer.deps, pending, { board, head: s.head, current });
  if (!result.ok || result.value.kind !== "unchanged" || !isDeepStrictEqual(result.attemptedBy, { ref: own, host: holder.host })) return hold;
  return { ok: true, value: { kind: "note-saved", message: "Confirmed the saved note.", reconciled: true } } as const;
}

function recoveryQuestion(note: string, board: string, inputs: unknown[]) {
  const key = JSON.stringify(inputs);
  return [
    "The board already contains " + JSON.stringify(note) + " at " + board + ".",
    "Clear only the matching local pending entry. Keep the claim and send nothing.",
    "Reply “" + answer + "” to confirm. Note check " + Bun.CryptoHasher.hash("sha256", key, "hex"),
  ].join("\n");
}
