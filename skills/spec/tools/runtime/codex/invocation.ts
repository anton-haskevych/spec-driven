import { join } from "node:path";
import { parseArgs } from "node:util";
import { parseContextRequest, SUB_COMMANDS, type IsSpecName } from "../../context/request";

export const ALIASES = new Map([...SUB_COMMANDS].map((mode) => [`skills/spec-${mode}/SKILL.md`, mode]));

function aliasMode(root: string, skill?: string): string | undefined {
  if (skill === undefined || skill === join(root, "skills/spec/SKILL.md")) return undefined;
  for (const [file, mode] of ALIASES) {
    if (skill === join(root, file)) return mode;
  }
  throw new Error("loaded skill must be the canonical spec skill or an alias from this candidate");
}

export function parseInvocation(args: string[], root: string, isSpecName: IsSpecName) {
  const { values, positionals, tokens } = parseArgs({ args, tokens: true, allowPositionals: true, options: {
    confirmed: { type: "boolean" }, skill: { type: "string" }, request: { type: "string" }, revision: { type: "string" }, "legacy-project": { type: "string" },
  } });
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.kind === "option-terminator") break;
    if (token.kind === "positional") throw new Error("put command arguments after --");
    if (seen.has(token.name)) throw new Error(`duplicate --${token.name}`);
    seen.add(token.name);
  }
  if (!values.request?.trim() || !values.revision || !values["legacy-project"]) {
    throw new Error("native entry requires --request, --revision and --legacy-project; --assets identifies candidate content only");
  }
  const mode = aliasMode(root, values.skill);
  const request = parseContextRequest(mode ? [mode, values.request] : [values.request], isSpecName);
  return {
    request, confirmed: values.confirmed, revision: values.revision, legacyProjectDir: values["legacy-project"],
    ...(values.skill ? { skill: values.skill } : {}),
    ...(positionals.length ? { command: positionals } : {}),
  };
}
