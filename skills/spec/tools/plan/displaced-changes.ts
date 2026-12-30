import { namesSpec } from "../record/change-kinds";
import { phaseCommandName } from "../record/change-words";
import { ago } from "../board/cells";
import { isDeepStrictEqual } from "node:util";
import { isPlainObject } from "../record/document";
import { parseJson } from "../core/json";
import type { ChangesHere } from "../record/changes-here";
import type { DisplacedChange } from "../record/displaced";
import { crewId } from "../runtime/identity";
import { readActor } from "../sessions/session-doc";
import { isNoteOf } from "./ops/note-baseline";

const HOW_TO_SETTLE = "Read it beside the note that is on the board now, then write one note that says what still counts, or clear it.";
export const SETTLES_IT = `\`record status\` shows all of it. ${HOW_TO_SETTLE}`;
const CORRECT = "Check the saved work against the board and make the correction through the original command.";

export const recoveryAdvice = (changes: readonly DisplacedChange[]) => [
  ...(changes.some(({ command }) => command === "note") ? [HOW_TO_SETTLE] : []),
  ...(changes.some(({ command }) => command !== "note") ? [CORRECT] : []),
];

const open = (changes: Pick<ChangesHere, "displaced"> | undefined): readonly DisplacedChange[] => {
  const all = changes?.displaced();
  return all?.ok ? all.value : [];
};

export const displacedNotes = (changes: Pick<ChangesHere, "displaced"> | undefined, spec: string, phase: string): DisplacedChange[] =>
  open(changes).filter(({ command, args }) => isNoteOf({ command, args: parseJson(args) }, spec, phase));

export function corrections(changes: ChangesHere, command: string, args: unknown, reader: string): number[] {
  return open(changes).flatMap((earlier) => {
    if (phaseCommandName(earlier.command) !== phaseCommandName(command) || !earlier.shownTo.includes(reader)) return [];
    const saved = parseJson(earlier.args);
    if (!isPlainObject(saved) || !isPlainObject(args)) return [];
    // An edit or a drop: whatever is said about that task now is the answer. Tasks that were added have no number yet.
    if (phaseCommandName(command) === "tick" || (phaseCommandName(command) === "task" && typeof args.task === "string")) return saved.spec === args.spec && saved.task === args.task ? [earlier.id] : [];
    if (phaseCommandName(command) === "revise") return phasesOf(saved).every((phase) => phasesOf(args).includes(phase)) ? [earlier.id] : [];
    const { at: _then, ...original } = saved, { at: _now, ...current } = args;
    return isDeepStrictEqual(original, current) ? [earlier.id] : [];
  });
}

// The phases that a saved revision names. A new one is a correction only when it deals with all of them.
function phasesOf({ spec, steps }: Record<string, unknown>): string[] {
  const changes = Array.isArray(steps) ? steps.flatMap((step) => isPlainObject(step) && isPlainObject(step.change) ? Object.values(step.change) : []) : [];
  return changes.flatMap((change) => {
    if (!isPlainObject(change)) return [];
    const { fromSpec = spec, toSpec = fromSpec } = change;
    return [["phase", fromSpec], ["id", fromSpec], ["fromPhase", fromSpec], ["toPhase", toSpec]].flatMap(([key, name]) => typeof change[String(key)] === "string" ? [`${name}#${change[String(key)]}`] : []);
  });
}

export const displacedLines = (changes: Pick<ChangesHere, "displaced"> | undefined, spec: string): string[] =>
  open(changes).flatMap((change) => {
    if (!namesSpec({ command: change.command, args: parseJson(change.args) }, spec)) return [];
    const advice = change.command === "note" ? SETTLES_IT : `\`record status\` shows all of it. ${CORRECT}`;
    return [`Kept on this computer and not on the board: ${about(change)} (${change.reason}). ${advice}`];
  });

export function madeIn({ author }: DisplacedChange): string | undefined {
  const saved = parseJson(author), actor = isPlainObject(saved) ? readActor(saved.actor) : undefined;
  return actor && crewId(actor.ref);
}

export function wholeChange(change: DisplacedChange, now: Date): string {
  const saved = parseJson(change.args), text = isPlainObject(saved) ? saved.note : change.args, session = madeIn(change), by = session === undefined ? "" : ` by session ${session}`;
  const head = `Not on the board: ${about(change)}${by}, ${ago(new Date(change.madeAt), now)} ago. ${change.reason}.`;
  if (change.command !== "note") return `${head}\n--- all of it ---\n${change.args}\n${change.author}\nMarker ${change.marker ?? "unknown"}\n--- end ---`;
  return typeof text === "string" ? `${head}\n--- all of it ---\n${text.trimEnd()}\n--- end ---` : head;
}

function about({ command, args }: DisplacedChange): string {
  const saved = parseJson(args);
  if (!isPlainObject(saved)) return `a saved ${command}`;
  if (phaseCommandName(command) === "tick") return `tick of ${saved.spec} task ${saved.task}`;
  if (command !== "note") return `a saved ${command}`;
  return `${saved.note === undefined ? "a clear of the" : "a"} hand-off note of ${saved.spec} phase ${saved.phase}`;
}
