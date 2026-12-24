import { isAbsolute, resolve } from "node:path";
import { isPhaseId, normalizePhaseHint, SUB_COMMANDS } from "../context/request";
import type { Result } from "../core/result";
import { isPrGroup, SPEC_NAME } from "./title";

export const LAUNCH_USAGE = "launch <sub-command> <spec-name> [<phase> | <group> [hold]]";

export interface LaunchRequest {
  subCommand: string;
  spec: string;
  target?: string;
  hold: boolean;
}

export function launchPrompt({ subCommand, spec, target, hold }: Pick<LaunchRequest, "subCommand"> & Partial<LaunchRequest>): string {
  return ["/spec-driven:spec", subCommand, spec, target, hold ? "hold" : undefined].filter(Boolean).join(" ");
}

const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}]/u;

export function terminalWord(text: string): boolean {
  return !!text && !CONTROL.test(text);
}

export function checkoutPath(path: string): boolean {
  return terminalWord(path) && isAbsolute(path) && resolve(path) === path;
}

export function launchRequest(args: readonly string[], scope: "legacy" | "interactive" = "legacy"): Result<LaunchRequest> {
  if (args.some((arg) => CONTROL.test(arg))) return { ok: false, reason: "unexpected control character in launch request" };
  const [subCommand, specName, targetArg, ...extra] = args;
  const hold = subCommand === "babysit" && extra.length === 1 && extra[0] === "hold";
  if (!subCommand || !specName || (extra.length > 0 && !hold)) return { ok: false, reason: `usage: ${LAUNCH_USAGE}` };
  if (!SUB_COMMANDS.has(subCommand)) return { ok: false, reason: `unknown sub-command ${subCommand} (${[...SUB_COMMANDS].join(", ")})` };
  if (!SPEC_NAME.test(specName)) return { ok: false, reason: `spec name must be kebab-case: ${specName}` };
  const target = launchTarget(subCommand, targetArg, scope);
  if (!target.ok) return target;
  return { ok: true, value: { subCommand, spec: specName, target: target.value, hold } };
}

function launchTarget(subCommand: string, token: string | undefined, scope: "legacy" | "interactive"): Result<string | undefined> {
  if (subCommand === "oversee-crew") return { ok: false, reason: "oversee-crew isn't launched: type /spec oversee-crew [<spec>] in the project's main checkout" };
  if (subCommand === "babysit") {
    if (token === undefined) return { ok: false, reason: "babysit needs a PR group: launch babysit <spec-name> <group>" };
    return isPrGroup(token) ? { ok: true, value: token } : { ok: false, reason: `not a PR group: ${token}` };
  }
  if (token === undefined) return { ok: true, value: undefined };
  if (subCommand !== "execute" && !(scope === "interactive" && subCommand === "resume")) return { ok: false, reason: "a phase only goes with execute" };
  return isPhaseId(token) ? { ok: true, value: normalizePhaseHint(token) } : { ok: false, reason: `not a phase id: ${token}` };
}
