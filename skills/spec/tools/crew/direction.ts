import { SPEC_NAME } from "../launch/title";
import { revisionOptions } from "../plan/revision-scope";

const THEIR_WORDS = "--their-words";

// An answer is the overseer's own unless it says otherwise. Forgotten the other way round, its decision would read like the
// person's approval.
function withAnswerer(command: readonly string[]): string[] {
  const isAnswer = (command[0] === "question" && command[1] === "answer") || (command[0] === "phase" && command[1] === "unpark");
  if (!isAnswer) return [...command];
  return command.includes(THEIR_WORDS) ? command.filter((word) => word !== THEIR_WORDS) : [...command, "--as-overseer"];
}

const VERBS = ["plan", "ship", "spec-status", "question", "phase"];
const PHASE_CHANGES = ["set", "add", "split", "move", "task", "park", "unpark", "note"];

interface Direction { spec?: string; command: string[]; target: string; isPlan: boolean }

export function direction(args: readonly string[]): Direction | undefined {
  const spec = args[0] === "--spec" ? args[1] : undefined;
  const words = args.slice(spec === undefined ? 0 : 2);
  // An overseer from before the hub names itself first, or says --before-start.
  const command = VERBS.includes(words[0] ?? "") ? words : words.slice(1);
  const [verb = "", action = "", name] = command;
  const target = verb === "ship" || verb === "spec-status" ? action : name;
  const isPlan = spec !== undefined && verb === "plan" && (action === "show"
    || (action === "revise" && command[3] === "--file" && !!command[4] && revisionOptions(command.slice(5)).also?.length === 0));
  const isAllowed = isPlan || verb === "ship" || verb === "spec-status" || (verb === "question" && action === "answer") || (verb === "phase" && PHASE_CHANGES.includes(action));
  if (!isAllowed || !target || !SPEC_NAME.test(target) || (spec !== undefined && spec !== target)) return undefined;
  return { ...(spec !== undefined && { spec }), command: withAnswerer(command), target, isPlan };
}
