import { bindBoardInvocation } from "./board-invocation";
import { applyFieldRequest } from "./field-request";
import { validFieldRequest, type FieldRequest } from "./field-request-target";
import type { RestartCatalogs } from "./installed-restart";

const usage = { ok: false, reason:
  "Use owner, ship, spec-status or focus for one spec." } as const;

export function fieldCommand(argv: readonly string[]): Extract<FieldRequest, { action: "field" }> | undefined {
  if (!Array.isArray(argv) || argv.some(arg => typeof arg !== "string")) return;
  const [command, first, second, third]: readonly string[] = argv;
  if (command === "focus") {
    if (first === "drop" ? argv.length !== 3 : argv.length !== 4) return;
    const request = { action: "field" as const, intent: { key: "focus", spec: second, focus: first, value: first === "drop" ? null : third } };
    if (validFieldRequest(request)) return request;
    return;
  }
  if (argv.length !== 3 || (command !== "owner" && command !== "ship" && command !== "spec-status")) return;
  const key = command === "spec-status" ? "status" : command;
  const value = key === "owner" && second === "none" ? null : second;
  const request = { action: "field" as const, intent: { key, spec: first, value } };
  if (validFieldRequest(request, "preview")) return request;
}

export async function runFieldCommand(argv: readonly string[], readers?: RestartCatalogs) {
  const request = fieldCommand(argv);
  if (!request) return usage;
  try {
    const bound = await bindBoardInvocation("question", readers);
    return bound ? await applyFieldRequest(bound, request) : usage;
  } catch { return usage; }
}

if (import.meta.main) {
  const result = await runFieldCommand(Bun.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
