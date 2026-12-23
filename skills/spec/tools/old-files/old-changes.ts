import { hostname } from "node:os";
import { isPlainObject, parseDoc } from "../record/document";
import { digest } from "../core/digest";
import type { ChangePlanners } from "../record/next-group";
import type { MarkedChange } from "../record/unsent";
import type { RecordView } from "../record/view";
import { OLDER_PLUGIN } from "../record/write";
import { phaseDocPath } from "../plan/kinds";
import { legacyClaudeRef } from "../sessions/own";
import { readActor } from "../sessions/session-doc";

// A change of the board that a version up to 2.101 kept in `outbox/<n>.json` until the remote answered.

export type OldChange = { change: MarkedChange } | { about: string; why: string };

export function oldChange(name: string, text: string, commonDir: string, { planners, board }: { planners: ChangePlanners; board: RecordView }): OldChange {
  const saved = parseDoc(text);
  if (!isPlainObject(saved) || typeof saved.command !== "string") return { about: name, why: "it can't be read" };
  const { command, args, refused, session } = saved, about = `${command} ${aboutOf(args)}`.trim();
  if (typeof refused === "string" && saved.waits !== true && !isRefusedForItsVersion(refused)) return { about, why: `it was refused: ${refused}` };
  const actor = readActor(saved.actor) ?? (typeof session === "string" ? { ref: legacyClaudeRef(session), host: hostname() } : undefined);
  if (!planners[command]?.(args, actor)) return { about, why: "it can't be read" };
  if (isThere(command, args, board)) return { about, why: "it is on the board already" };
  const madeAt = Date.parse(String(saved.queuedAt));
  return { change: { command, args, ...(actor && { actor }), madeAt: Number.isFinite(madeAt) ? madeAt : 0, marker: digest([commonDir, name, text]) } };
}

// Said by a version that could not read the spec. This one can.
const isRefusedForItsVersion = (reason: string) => reason === OLDER_PLUGIN || reason.endsWith(" is not on the board");

function aboutOf(args: unknown): string {
  if (!isPlainObject(args)) return "";
  const { spec, task, phase, id } = args;
  return [spec, task ?? phase ?? id].filter((each) => typeof each === "string").join(" ");
}

// Those versions tried again without knowing whether the first try had arrived. Whatever adds something would add it twice.
function isThere(command: string, args: unknown, board: RecordView): boolean {
  if (!isPlainObject(args)) return false;
  const spec = String(args.spec), fieldsOf = (path: string) => { const doc = board.doc(path); return isPlainObject(doc) ? doc : {}; };
  if (command === "add") return board.paths().some((path) => path.startsWith(phaseDocPath(spec, "").replace(/\.json$/, "")) && fieldsOf(path).title === args.title);
  if (command !== "task" || args.action !== "add" || !Array.isArray(args.texts)) return false;
  const { tasks } = fieldsOf(phaseDocPath(spec, String(args.phase)));
  const texts = Array.isArray(tasks) ? tasks.map((task) => isPlainObject(task) ? task.text : undefined) : [];
  return args.texts.every((text) => texts.includes(text));
}
