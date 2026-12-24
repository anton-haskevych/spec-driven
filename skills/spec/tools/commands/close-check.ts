import { parseArgs } from "node:util";
import type { Env } from "../core/env";
import { gitAt } from "../core/git";
import { systemRunner, type Runner } from "../core/run";
import type { Seamed } from "../core/git-seams";
import { alsoHere } from "../close/also-here";
import { affectsSpec } from "../close/board";
import type { CloseFacts } from "../close/facts";
import { gatherCloseFacts } from "../close/gather";
import { closeScope, type ScopeRequest } from "../close/scope";
import { closeLine, closeSentence, openLines } from "../close/sentence";
import { closeVerdict } from "../close/verdict";
import { sendFirst } from "../plan/send-first";
import { ghClient } from "../pr/gh";

export const CLOSE_CHECK_USAGE = "close-check <spec-name> [--json] [--also <path>]…";

interface CloseRequest extends ScopeRequest { json: boolean }

// The reading half of `finish`, for a session that goes on: the same checks and the same sentence, and nothing is changed.
// What was just saved leaves within seconds, so it is no reason to keep a session open.
export async function closeCheckCommand(projectDir: string, args: readonly string[], deps: { runner: Runner; env?: Env } & Seamed = { runner: systemRunner }): Promise<string> {
  const request = parseRequest(args);
  if (typeof request !== "string") await sendFirst(gitAt(projectDir, deps.runner), deps, (change) => affectsSpec(change, request.spec) !== false);
  return closeCheckReport(projectDir, args, deps.runner, new Date(), deps.env);
}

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
  return typeof scope === "string" ? scope : gatherCloseFacts({ git, gh: ghClient(projectDir, runner) }, scope);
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
