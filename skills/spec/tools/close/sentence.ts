import type { CloseFacts, WorkedPhase } from "./facts";
import { keepsWork, settledBy, type OpenPoint } from "./open-point";
import type { CloseVerdict, Where } from "./verdict";

// design.md → The close sentence: modes print these words as they are, so no other file phrases a close. It says only what
// was checked, and nothing that only an agent understands.
export function closeSentence(verdict: CloseVerdict, { folderGoes: goes = false } = {}): string {
  const [first] = verdict.open;
  if (verdict.kind === "blocked") {
    const inTheWay = verdict.open.find(keepsWork) ?? first;
    return `Not yet: ${inTheWay ? asked(inTheWay) : "I couldn't check everything"}.`;
  }
  const words = [...verdict.worked.flatMap(phaseWords), verdict.kind === "passed-on" ? verdict.why : `this session's work is ${verdict.isLeaving ? leavingWords(verdict.where) : whereWords(verdict.where)}`];
  const all = words.length > 1 ? `${words.slice(0, -1).join(", ")}, and ${words.at(-1)}` : words.join("");
  return ["Yes, you can close.", `${all[0]?.toUpperCase()}${all.slice(1)}.`, ...goes ? ["This folder is removed after you close, unless something in it is nowhere else."] : [], ...first ? [`One thing for you: ${asked(first)}.`] : []].join(" ");
}

// Prune takes a finished folder that nobody is in, and leaves one with edits.
export const folderGoes = ({ uncommitted, remote }: CloseFacts): boolean =>
  remote.kind === "read" && remote.isFolderDone && remote.elsewhere.length === 0 && uncommitted.ok && uncommitted.value.length === 0;

// One line for whoever works on it.
export function closeLine(verdict: CloseVerdict): string {
  if (verdict.kind === "blocked") return "Close: not yet";
  if (verdict.kind === "passed-on") return `Close: ${verdict.why}`;
  const left = verdict.followUps?.length ? " · Left: " + verdict.followUps.join(", ") : "";
  return safeLine(verdict.where, verdict.isLeaving) + left;
}

function safeLine(where: Where, isLeaving: boolean): string {
  if (isLeaving) return `Close: safe · saved here, being sent${where.kind === "main" ? "" : ` · ${where.branch}`}`;
  switch (where.kind) {
    case "main": return "Close: safe · on main";
    case "pr": return `Close: safe · PR #${where.pr} (${where.branch})`;
    case "unopened": return `Close: safe · ${where.branch}, PR opens after ${phaseList(where.opensAfter)}`;
    case "branch": return `Close: safe · ${where.branch}`;
  }
}

export const openLines = (open: readonly OpenPoint[]): string[] => open.map(({ thing, next }) => `Open: ${thing} — ${next}`);

const asked = (point: OpenPoint) => settledBy(point) === "person" ? `${point.thing} — ${point.next}` : point.thing;

function phaseWords({ id, isPr, isDone, isHeld, tasks: { done, total } }: WorkedPhase): string[] {
  if (isPr) return [];
  return [isDone ? `phase ${id} is done` : `phase ${id} ${isHeld ? "has" : "is handed off with"} ${done} of ${total} tasks done`];
}

function whereWords(where: Where): string {
  switch (where.kind) {
    case "main": return "on main";
    case "pr": return `on the remote in PR #${where.pr} (${where.branch}), headed to main`;
    case "unopened": return `on the remote on ${where.branch}, whose PR opens when ${phasesDone(where.opensAfter)}`;
    case "branch": return `on the remote on ${where.branch}`;
  }
}

// Never as if it were there already.
function leavingWords(where: Where): string {
  const saved = "saved on this computer and being sent to the remote";
  switch (where.kind) {
    case "main": return saved;
    case "pr": return `${saved} for PR #${where.pr} (${where.branch})`;
    case "unopened": return `${saved} on ${where.branch}, whose PR opens when ${phasesDone(where.opensAfter)}`;
    case "branch": return `${saved} on ${where.branch}`;
  }
}

const phasesDone = (ids: readonly string[]): string => `${phaseList(ids)} ${ids.length > 1 ? "are" : "is"} done`;
const phaseList = (ids: readonly string[]): string => ids.length <= 1 ? `phase ${ids[0] ?? "?"}` : `phases ${ids.slice(0, -1).join(", ")} and ${ids.at(-1)}`;
