import { join } from "node:path";
import { parseArgs } from "node:util";
import { contextCommand, splitHold } from "../../context/request";
import { expandNamedTick } from "../../crew/short-command";
import { ALIASES } from "../package/contents";

// What a Codex session typed: a command, or the request its skill was loaded for, which may name a command after `--`.
//   codex.ts <command>
//   codex.ts spec "<request>" [<revision>] [-- <command>]
//   codex.ts --skill <SKILL.md> --request "<request>" [--revision <revision>] [-- <command>]
export interface Invocation {
  // Of the request. `route` when it names none.
  mode?: string;
  command: string[];
  // The request alone: it runs what loading the skill runs for Claude.
  isBare: boolean;
  // The package the session was told to use.
  revision?: string;
  // The request says that a person reviews the PR first.
  hold: boolean;
}

interface Front { alias?: string; request: string; revision?: string }

const USAGE = 'usage: codex.ts <command> | codex.ts spec "<request>" [<revision>] [-- <command>]';
const REVISION = /^sha256:[a-f0-9]{64}$/;

export function parseInvocation(argv: readonly string[], root: string): Invocation {
  if (!argv.length) throw Error(USAGE);
  if (!namesSkill(argv)) return { command: expandNamedTick([...argv]), isBare: false, hold: false };
  const end = argv.indexOf("--");
  const front = end === -1 ? argv : argv.slice(0, end), command = end === -1 ? [] : expandNamedTick(argv.slice(end + 1));
  if (end !== -1 && !command.length) throw Error(USAGE);
  const { alias, request, revision } = front[0]?.startsWith("--") ? longFront(front, root) : shortFront(front);
  const asked = [...(alias ? [alias] : []), request];
  const { mode, args } = contextCommand(asked);
  const isShortCrew = mode === "route" && args[0] === "oversee";
  const known = { mode: isShortCrew ? "oversee-crew" : mode, hold: mode === "babysit" && splitHold(args.slice(1)).hold, ...(revision !== undefined && { revision }) };
  if (command.length) return { ...known, command, isBare: false };
  return { ...known, isBare: true, command: known.mode === "oversee-crew" ? overseer(isShortCrew ? args.slice(1) : args) : ["context", ...asked] };
}

const skillFile = (name: string) => `skills/${name}/SKILL.md`;

// `spec-status` is a skill and a command. Only the command has a new status where the skill has a revision.
function namesSkill([name = "", , third]: readonly string[]): boolean {
  if (name === "spec-status" && third !== undefined && third !== "--" && !REVISION.test(third)) return false;
  return name.startsWith("--") || name === "spec" || ALIASES.has(skillFile(name));
}

function overseer([spec, ...more]: readonly string[]): string[] {
  if (more.length) throw Error("expected oversee-crew [<spec>]");
  return ["crew", "overseer", ...(spec ? ["--spec", spec] : [])];
}

function shortFront([skill = "", request, revision, ...more]: readonly string[]): Front {
  const alias = ALIASES.get(skillFile(skill));
  if (request === undefined || more.length) throw Error(USAGE);
  if (revision !== undefined && !REVISION.test(revision)) throw Error("expected the package revision after the request");
  return { request, ...(alias && { alias }), ...(revision !== undefined && { revision }) };
}

function longFront(argv: readonly string[], root: string): Front {
  const { values, tokens } = parseArgs({ args: [...argv], tokens: true, options: {
    skill: { type: "string" }, request: { type: "string" }, revision: { type: "string" },
  } });
  const { skill, request, revision } = values;
  if (skill === undefined || request === undefined || tokens.length !== Object.keys(values).length) throw Error("expected one --skill, one --request and at most one --revision");
  const alias = [...ALIASES].find(([file]) => skill === join(root, file))?.[1];
  if (!alias && skill !== join(root, "skills/spec/SKILL.md")) throw Error("the loaded skill belongs to another package than this codex.ts");
  return { request, ...(alias && { alias }), ...(revision !== undefined && { revision }) };
}
