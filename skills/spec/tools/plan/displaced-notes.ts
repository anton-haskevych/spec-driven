import { ago } from "../board/cells";
import { isPlainObject } from "../record/document";
import { parseJson } from "../core/json";
import type { ChangesHere } from "../record/changes-here";
import type { DisplacedChange } from "../record/displaced";
import { crewId } from "../runtime/identity";
import { readActor } from "../sessions/session-doc";
import { isNoteOf } from "./ops/note-baseline";

// Hand-off notes that the board has no place for any more, for people.

export const HOW_TO_SETTLE = "Read it beside the note that is on the board now, then write one note that says what still counts, or clear it.";
export const SETTLES_IT = `\`record status\` shows all of it. ${HOW_TO_SETTLE}`;

const open = (changes: Pick<ChangesHere, "displaced"> | undefined): readonly DisplacedChange[] => {
  const all = changes?.displaced();
  return all?.ok ? all.value : [];
};

export const displacedNotes = (changes: Pick<ChangesHere, "displaced"> | undefined, spec: string, phase?: string): DisplacedChange[] =>
  open(changes).filter(({ command, args }) => {
    const saved = parseJson(args);
    return isPlainObject(saved) && saved.spec === spec && (phase === undefined || isNoteOf({ command, args: saved }, spec, phase));
  });

// For the start of a session: only that there is something.
export const displacedLines = (changes: Pick<ChangesHere, "displaced"> | undefined, spec: string): string[] =>
  displacedNotes(changes, spec).map((change) => `Kept on this computer and not on the board: ${about(change)} (${change.reason}). ${SETTLES_IT}`);

// The session it was made in.
export function madeIn({ author }: DisplacedChange): string | undefined {
  const saved = parseJson(author), actor = isPlainObject(saved) ? readActor(saved.actor) : undefined;
  return actor && crewId(actor.ref);
}

export function wholeChange(change: DisplacedChange, now: Date): string {
  const saved = parseJson(change.args), text = isPlainObject(saved) ? saved.note : change.args, session = madeIn(change), by = session === undefined ? "" : ` by session ${session}`;
  const head = `Not on the board: ${about(change)}${by}, ${ago(new Date(change.madeAt), now)} ago. ${change.reason}.`;
  return typeof text === "string" ? `${head}\n--- all of it ---\n${text.trimEnd()}\n--- end ---` : head;
}

function about({ command, args }: DisplacedChange): string {
  const saved = parseJson(args);
  if (!isPlainObject(saved)) return `a saved ${command}`;
  return `${saved.note === undefined ? "a clear of the" : "a"} hand-off note of ${saved.spec} phase ${saved.phase}`;
}
