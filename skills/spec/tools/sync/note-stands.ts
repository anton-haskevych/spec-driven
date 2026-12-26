import { readPhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath } from "../plan/kinds";
import { isNoteOf, noteDigest, readBasedOn } from "../plan/ops/note-baseline";
import { noteChanged } from "../plan/ops/phase-state";
import type { DocumentVersion, RecordHistory } from "../record/confirmed";
import { isPlainObject, parseDoc } from "../record/document";
import type { Brought } from "../record/next-group";
import type { UnsentChange } from "../record/unsent";

interface Board { tip: string; unsent: readonly UnsentChange[]; history(): Pick<RecordHistory, "versions"> }

// Somebody can write a note and clear it again, and then the board looks as if nobody had been there. So the way from the
// board an edit was made on counts too: the last one who changed the note must be this computer itself, with the edit it
// goes on from. Undefined: nothing is in its way.
export function noteStands({ id, command, args }: UnsentChange, { tip, unsent, history }: Board): Brought | undefined {
  if (command !== "note" || !isPlainObject(args)) return undefined;
  const { spec, phase } = args, base = readBasedOn(args.basedOn);
  if (!base || typeof spec !== "string" || typeof phase !== "string") return undefined;
  const versions = base.tip === tip ? { ok: true as const, value: [] } : history().versions(phaseDocPath(spec, phase), base.tip, tip);
  if (!versions.ok) return { kind: "offline", reason: versions.reason };
  if (versions.value === "replaced") return { kind: "gone", reason: `the board was replaced on the remote, and nobody can tell whether Phase ${phase}'s note changed` };
  const queued = unsent.filter((each) => each.id < id && isNoteOf(each, spec, phase)).map(({ marker }) => marker);
  const last = [...noteChanges(versions.value), ...queued].at(-1);
  return last === undefined || last === base.after ? undefined : { kind: "gone", reason: noteChanged(phase) };
}

const NOBODY_HERE = "";

function noteChanges(versions: readonly DocumentVersion[]): string[] {
  const notes = versions.map(({ text }) => text === undefined ? "no phase" : noteDigest(readPhaseDoc(parseDoc(text)).doc?.handoff));
  return versions.flatMap(({ marker = NOBODY_HERE }, index) => index > 0 && notes[index] !== notes[index - 1] ? [marker] : []);
}
