import { parseArgs } from "node:util";
import type { Env } from "../core/env";
import { gitAt } from "../core/git";
import { gitRoot } from "../core/spec-folders";
import { systemRunner, type Runner } from "../core/run";
import { alsoHere } from "../close/also-here";
import type { CloseFacts } from "../close/facts";
import { gatherCloseFacts } from "../close/gather";
import { originSeen } from "../close/origin-seen";
import { closeScope, type ScopeRequest } from "../close/scope";
import { closeLine, closeSentence, openLines } from "../close/sentence";
import { closeVerdict } from "../close/verdict";
import { ownSessionId } from "../sessions/own";

export const CLOSE_CHECK_USAGE = "close-check <spec-name> [--json] [--also <path>]…";

interface CloseRequest extends ScopeRequest { json: boolean }

// The reading half of `finish`, for a session that goes on: the same checks and the same sentence, and nothing is changed.
// Its board is brought up to date before it (dispatch.ts), with one look at origin at most.
export function closeCheckReport(projectDir: string, args: readonly string[], runner: Runner = systemRunner, now = new Date(), env: Env = process.env): string {
  const request = parseRequest(args);
  if (typeof request === "string") return request;
  const facts = readCloseFacts(projectDir, request, { runner, now, env });
  if (typeof facts === "string") return `close-check: ${facts}`;
  const verdict = closeVerdict(facts), also = alsoHere(facts), sentence = closeSentence(verdict);
  if (request.json) return JSON.stringify({ verdict, sentence, ...(also.length && { alsoHere: also.join("\n") }) });
  return [...also, ...openLines(verdict.open), closeLine(verdict), sentence].join("\n");
}

export function readCloseFacts(projectDir: string, request: ScopeRequest, { runner, now, env }: { runner: Runner; now: Date; env: Env }): CloseFacts | string {
  const git = gitAt(projectDir, runner), scope = closeScope(projectDir, request, { git, runner, now, env });
  const root = gitRoot(projectDir) ?? projectDir;
  return typeof scope === "string" ? scope : gatherCloseFacts({ git: gitAt(root, runner), origin: originSeen(git, ownSessionId(env)) }, scope);
}

function parseRequest(args: readonly string[]): CloseRequest | string {
  const isJson = args.includes("--json"), request = closeRequest(args.filter((arg) => arg !== "--json"), CLOSE_CHECK_USAGE);
  return typeof request === "string" ? request : { ...request, json: isJson };
}

// What `finish` and `close-check` are asked with. A text is the usage.
export function closeRequest(args: readonly string[], usage: string): ScopeRequest | string {
  try {
    const { values, positionals } = parseArgs({ args: [...args], options: { also: { type: "string", multiple: true } }, allowPositionals: true, strict: true });
    const [spec, ...extra] = positionals;
    return spec === undefined || extra.length > 0 ? `usage: ${usage}` : { spec, also: values.also ?? [] };
  } catch {
    return `usage: ${usage}`;
  }
}
