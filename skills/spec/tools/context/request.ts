export interface ContextRequest {
  mode: string;
  name?: string;
  hint?: string;
}

export type IsSpecName = (name: string) => boolean;

export const SUB_COMMANDS = new Set(["prep", "create", "resume", "execute", "review", "update", "handoff", "status", "list", "card", "idea", "babysit", "oversee-crew"]);

export function guideFile(mode: string): string {
  return mode === "idea" ? "card.md" : mode + ".md";
}

// As a hint: the phase that somebody left.
export const CONTINUE = "continue";

const TRAILING_PUNCTUATION = /[.,;:!?]+$/;
const PHASE_ID = /^\d+[a-z]*(\.\d+)?$/i;
const PHASE_WORD_WITH_ID = /^phase[-\s]*\d+[a-z]*(\.\d+)?$/i;
const PHASE_WORD = /^phase$/i;
const PHASE_PREFIX = /^phase[-\s]*/i;

export function contextCommand(argv: readonly string[]) {
  const tokens = tokenize(argv);
  const first = tokens[0]?.toLowerCase();
  const last = tokens.at(-1)?.toLowerCase();
  if (first && SUB_COMMANDS.has(first)) return { mode: first, args: tokens.slice(1) };
  if (last && SUB_COMMANDS.has(last)) return { mode: last, args: tokens.slice(0, -1) };
  return { mode: "route", args: tokens };
}

export function parseContextRequest(argv: readonly string[], isSpecName: IsSpecName = () => false): ContextRequest {
  const { mode, args } = contextCommand(argv);
  if (mode === "route") return { mode, name: args[0], hint: undefined };
  return withChunkReferenceAsHint(mode, args, isSpecName);
}

export function normalizePhaseHint(hint: string): string {
  return hint.replace(PHASE_PREFIX, "").trim();
}

// `hold` among the words after a babysitter's spec says that a person reviews the PR first. It is never part of the group.
export function splitHold(words: readonly string[]): { hold: boolean; group: string[] } {
  const group = words.filter((word) => word.toLowerCase() !== "hold");
  return { hold: group.length < words.length, group };
}

// The chunk-hint rule for one token: `6`, `5b`, `9.10`, `phase6`, `phase-6`.
export function isPhaseId(token: string): boolean {
  return PHASE_ID.test(normalizePhaseHint(token));
}

function tokenize(argv: readonly string[]): string[] {
  return argv
    .flatMap((arg) => arg.split(/\s+/))
    .map((token) => token.replace(TRAILING_PUNCTUATION, ""))
    .filter(Boolean);
}

function withChunkReferenceAsHint(mode: string, rest: readonly string[], isSpecName: IsSpecName): ContextRequest {
  const [name, ...hint] = rest;
  if (name === undefined) return { mode, name: undefined, hint: undefined };
  if (isChunkReference(name, hint[0]) && !isSpecName(name)) return { mode, name: undefined, hint: rest.join(" ") };
  return { mode, name, hint: hint.join(" ") || undefined };
}

function isChunkReference(token: string, nextToken: string | undefined): boolean {
  if (["next", CONTINUE].includes(token.toLowerCase()) || PHASE_ID.test(token) || PHASE_WORD_WITH_ID.test(token)) return true;
  return PHASE_WORD.test(token) && nextToken !== undefined;
}
