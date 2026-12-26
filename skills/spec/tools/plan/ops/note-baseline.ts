import { digest } from "../../core/digest";
import { samePhase } from "../../core/phase-title";
import { normalizePhaseHint } from "../../context/request";
import { isPlainObject } from "../../record/document";
import type { SavedChange, UnsentChange } from "../../record/unsent";
import type { RecordView } from "../../record/view";
import type { Handoff } from "../docs/phase-doc";

// Which note an edit was made on. It can be sent much later, and then only this says whether somebody else was there.
export interface BasedOn {
  // The digest of that note.
  note: string;
  // The board it was read on.
  tip: string;
  // The marker of our own newest edit of this note that the board didn't have yet.
  after?: string;
}

export const NO_NOTE = "none";

// With who left it and when, because two people can leave the same words.
export function noteDigest(note: Handoff | undefined): string {
  if (!note) return NO_NOTE;
  const { at, by, note: text, actor } = note;
  return digest([at, by, text, ...(actor ? [actor.ref.source.runtime, actor.ref.source.key, actor.ref.id, actor.host.toLowerCase()] : [])]);
}

export function isNoteOf({ command, args }: SavedChange, spec: string, phase: string): boolean {
  return command === "note" && isPlainObject(args) && args.spec === spec && typeof args.phase === "string" && samePhase(normalizePhaseHint(args.phase), phase);
}

// `unsent` is from the same look as the board.
export function basedOn(note: Handoff | undefined, about: { spec: string; phase: string }, { tip }: Pick<RecordView, "tip">, unsent: readonly UnsentChange[]): BasedOn | undefined {
  if (tip.kind === "absent") return undefined;
  const after = unsent.findLast((change) => isNoteOf(change, about.spec, about.phase))?.marker;
  return { note: noteDigest(note), tip: tip.sha, ...(after !== undefined && { after }) };
}

export function readBasedOn(value: unknown): BasedOn | undefined {
  if (!isPlainObject(value) || typeof value.note !== "string" || typeof value.tip !== "string") return undefined;
  return { note: value.note, tip: value.tip, ...(typeof value.after === "string" && { after: value.after }) };
}
