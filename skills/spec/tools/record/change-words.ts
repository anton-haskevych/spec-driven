import { kindOf } from "./change-kinds";
import { isPlainObject } from "./document";
import type { SavedChange } from "./unsent";

// What a saved change was, for people: which command, on what, and what it said.

const WHERE_AND_WHO = new Set(["spec", "phase", "task", "id", "card", "action", "at", "by", "session", "tree", "actor", "ifVersion", "ifText", "expected", "evidence", "unpushed", "key", "also", "request", "filePlans", "requested"]);
const MOST = 160;

export function changeWords({ command, args }: Pick<SavedChange, "command" | "args">): string {
  if (!isPlainObject(args)) return command;
  const { action, spec, phase, task, id } = args, source = isPlainObject(args.source) ? args.source : {};
  const where = [spec, task ?? (phase === undefined ? id ?? source.card : `phase ${phase}`)].filter((each) => typeof each === "string").join(" ");
  // Of a step, what it changes. The numbers it got are for sending it.
  const told = Array.isArray(args.steps) ? { ...args, steps: args.steps.map((step) => isPlainObject(step) ? step.change : step) } : args;
  const said = Object.entries(told).flatMap(([name, value]) => contentOf(name, value)).join(", ");
  // People know a field's command by the field.
  const name = typeof args.key === "string" ? args.key : phaseCommandName(command);
  return [name, typeof action === "string" && action, where && `on ${where}`, said && `(${said.length > MOST ? `${said.slice(0, MOST)}…` : said})`].filter(Boolean).join(" ");
}

function contentOf(name: string, value: unknown): string[] {
  if (WHERE_AND_WHO.has(name) || value === undefined) return [];
  if (isPlainObject(value)) return Object.entries(value).flatMap(([inner, each]) => contentOf(inner, each));
  if (Array.isArray(value) && value.some(isPlainObject)) return value.flatMap((each) => contentOf(name, each));
  const values = (Array.isArray(value) ? value.flat() : [value ?? "none"]).map(String).filter(Boolean);
  // A sentence speaks for itself.
  return values.some((each) => each.includes(" ")) ? values.map((each) => `"${each}"`) : values.length ? [`${name} ${values.join(" ")}`] : [];
}

export const phaseCommandName = (command: string) => kindOf(command)?.name ?? command;
