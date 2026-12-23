import { join } from "node:path";
import { parseArgs } from "node:util";
import { expandNamedTick } from "../../crew/short-command";
import { contextCommand, SUB_COMMANDS } from "../../context/request";

export const ALIASES = new Map([...SUB_COMMANDS].map((mode) => [`skills/spec-${mode}/SKILL.md`, mode]));

function aliasMode(root: string, skill?: string): string | undefined {
  if (skill === undefined || skill === join(root, "skills/spec/SKILL.md")) return undefined;
  for (const [file, mode] of ALIASES) {
    if (skill === join(root, file)) return mode;
  }
  throw new Error("loaded skill must be the canonical spec skill or an alias from this candidate");
}

function parseOptions(args: string[]) {
  const { values, positionals, tokens } = parseArgs({ args, tokens: true, allowPositionals: true, options: {
    skill: { type: "string" }, request: { type: "string" }, revision: { type: "string" },
  } });
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind === "option-terminator") break;
    if (token.kind === "positional") throw new Error("put command arguments after --");
    if (seen.has(token.name)) throw new Error(`duplicate --${token.name}`);
    seen.add(token.name);
  }
  return { values, positionals, seen };
}

export function shortInvocation(argv: readonly string[]) {
  return argv[0] === "spec" || argv[0]?.startsWith("spec-") === true;
}

function shortFields([name, request, revision, separator, ...args]: readonly string[]) {
  const alias = name === "spec-support" ? "support" : name === "spec" ? undefined : ALIASES.get(`skills/${name}/SKILL.md`);
  if (name !== "spec" && !alias) throw Error("unknown spec skill");
  if (request === undefined) throw Error("expected the original request as one argument");
  if (revision !== undefined && !/^sha256:[a-f0-9]{64}$/.test(revision))
    throw Error("expected the selected package revision before --");
  if (separator !== undefined && (separator !== "--" || !args.length))
    throw Error("put the command after --");
  return { alias, request, revision, positionals: expandNamedTick(args) };
}

function ordinaryFields(argv: readonly string[], root: string) {
  if (shortInvocation(argv)) return shortFields(argv);
  const { values, positionals, seen } = parseOptions([...argv]);
  const { skill, request, revision } = values;
  if (!skill || request === undefined || seen.size !== (revision ? 3 : 2))
    throw Error("expected the loaded --skill and --request");
  const alias = skill === join(root, "skills/spec-support/SKILL.md") ? "support" : aliasMode(root, skill);
  return { alias, request, revision, positionals: expandNamedTick(positionals) };
}

export function parseOrdinary(argv: readonly string[], root: string) {
  const { alias, request, revision, positionals } = ordinaryFields(argv, root);
  if (alias === "support") {
    if (!revision) throw Error("Spec Support needs the selected package revision");
    return { alias, request, revision, positionals, mode: "support", words: [] };
  }
  const parsed = contextCommand(alias ? [alias, request] : [request]);
  const [first, ...rest] = parsed.args;
  const short = parsed.mode === "route" && first === "oversee";
  const mode = short ? "oversee-crew" : parsed.mode === "route" ? "resume" : parsed.mode;
  return { alias, request, revision, positionals, mode, words: short ? rest : parsed.args };
}

export function ordinaryRequest(argv: readonly string[], root: string) {
  const input = parseOrdinary(argv, root);
  if (!input.revision) throw Error("expected a package revision");
  return { ...input, revision: input.revision };
}

export type OrdinaryRequest = ReturnType<typeof ordinaryRequest>;

export function parseObservationInvocation(args: string[], root: string) {
  const { values, positionals, seen } = parseOptions(args);
  if (!values.revision || [...seen].some((key) => key !== "skill" && key !== "revision") || !args.includes("--")) {
    throw new Error("project observation requires --revision, optional --skill and a read request after --");
  }
  const alias = aliasMode(root, values.skill);
  if (alias && alias !== "list" && alias !== "status") throw new Error(`${alias} unavailable in project observation`);
  return { revision: values.revision, command: alias ? [alias, ...positionals] : positionals };
}
