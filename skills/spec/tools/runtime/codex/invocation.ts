import { join } from "node:path";
import { parseArgs } from "node:util";
import { expandNamedTick } from "../../crew/short-command";
import { fullCommit } from "../../core/commit";
import { contextCommand, isPhaseId, parseContextRequest, SUB_COMMANDS, type IsSpecName } from "../../context/request";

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
    "idea-slug": { type: "string" }, "from-prep": { type: "string" }, "reviewed-at": { type: "string" },
    "continue-at": { type: "string" }, confirmed: { type: "boolean" }, skill: { type: "string" }, request: { type: "string" }, revision: { type: "string" }, "legacy-project": { type: "string" },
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

export function parseInvocation(args: string[], root: string, isSpecName: IsSpecName) {
  const { values, positionals } = parseOptions(args);
  if (!values.request?.trim() || !values.revision) {
    throw new Error("native entry requires --request, --revision and --legacy-project; --assets identifies candidate content only");
  }
  const mode = aliasMode(root, values.skill);
  const parsed = parseContextRequest(mode ? [mode, values.request] : [values.request], isSpecName);
  if (!values["legacy-project"]) {
    const named = parsed.mode === "oversee-crew" && (!parsed.hint || parsed.hint === "hold") && !positionals.length;
    const reserved = parsed.mode === "execute" && !mode && parsed.hint && isPhaseId(parsed.hint)
      && values.request === "execute " + parsed.name + " " + parsed.hint;
    if (!values.skill || !parsed.name || values["legacy-project"] !== undefined || values.confirmed || (!named && !reserved))
      throw Error("isolated pilot requires --legacy-project");
  }
  const idea = values["idea-slug"];
  if (idea !== undefined && (parsed.mode !== "idea" || !(parsed.name || parsed.hint))) {
    throw new Error("--idea-slug requires the actual idea request");
  }
  const request = idea === undefined ? parsed : { mode: "idea", name: idea };
  const fromPrep = values["from-prep"];
  if (fromPrep !== undefined && (parsed.mode !== "create" || !fromPrep)) throw new Error("--from-prep requires create and its prep thread ID");
  const head = values["continue-at"];
  if (head !== undefined && (!["handoff", "review"].includes(request.mode) || values.confirmed || positionals.length || !fullCommit(head))) {
    throw new Error("--continue-at requires handoff or review and a full commit ID without another command");
  }
  const reviewedAt = values["reviewed-at"];
  if (reviewedAt !== undefined && (head || request.mode !== "review" || values.confirmed || positionals.length || !fullCommit(reviewedAt))) {
    throw new Error("--reviewed-at requires review and a full commit ID without another command");
  }
  return {
    ...(reviewedAt ? { reviewedAt } : {}),
    ...(fromPrep ? { fromPrep } : {}),
    ...(head ? { continueAt: head } : {}),
    request, confirmed: values.confirmed, revision: values.revision, legacyProjectDir: values["legacy-project"] ?? "",
    ...(values.skill ? { skill: values.skill } : {}),
    ...(positionals.length ? { command: positionals } : {}),
  };
}

export { fullCommit };

// Private planning needs the original text. The public context parser replaces it with the slug.
export function parseIdeaInvocation(argv: readonly string[], root: string) {
  const stage = argv[0] === "reply" ? "reply" : "question";
  const args = argv.slice(stage === "reply" ? 1 : 0);
  const { values, positionals, seen } = parseOptions(args);
  const { request: text, skill, "idea-slug": spec, revision, "legacy-project": legacyProjectDir } = values;
  if (seen.size !== 5 || !text || !skill || !spec || !revision || !legacyProjectDir) return;
  const alias = aliasMode(root, skill);
  if (alias ? alias !== "idea" : !text.startsWith("idea ")) return;
  const quote = alias ? text : text.slice(5);
  const [action, title] = positionals;
  const common = { stage, text, spec, skill, revision, legacyProjectDir } as const;
  if (action === "close" || action === "drop") {
    const prefix = action + " " + spec + " ";
    if (positionals.length !== 1 || !quote.startsWith(prefix)) return;
    const reason = quote.slice(prefix.length);
    if (!reason || reason.trim() !== reason || /[\r\n\0]/.test(reason)) return;
    return { ...common, action, reason } as const;
  }
  if (action !== "capture" && action !== "append") return;
  if (action === "capture" ? !title || positionals.length !== 2 : !quote.trim() || positionals.length !== 1) return;
  return { ...common, action, quote, title } as const;
}
