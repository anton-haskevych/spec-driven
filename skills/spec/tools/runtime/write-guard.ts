import { revisionOptions } from "../plan/revision-scope";
import { lstatSync } from "node:fs";
import type { Claim } from "../claims/claim";
import { claimsHere } from "../claims/on-this-computer";
import { gitAt, stateDir } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { direction } from "../crew/direction";
import { crewAction } from "../crew/crew-actions";
import { gitRoot } from "../core/spec-folders";
import { olderThanHub } from "../hub/open";

// What stops a command that changes something: a newer plugin that has used the hub, and whoever lost the work it is about.

export function writeRefusal(cwd: string, runner: Runner, protectedClaim?: (claim: Claim) => boolean): string | undefined {
  const old = olderThanHub();
  if (old || !protectedClaim) return old;
  const claims = claimsHere(gitAt(cwd, runner));
  if (!claims.ok) return claims.reason;
  return claims.value.some(protectedClaim) ? "worktree or branch now claimed" : undefined;
}

// For a process that goes on for long. A newer plugin may have started since it did.
export async function guardedWrite<T>(write: () => Promise<T>): Promise<Result<T>> {
  const old = olderThanHub();
  return old ? { ok: false, reason: old } : { ok: true, value: await write() };
}

// Whether a command only looks. Whoever runs one is never stopped and needs no crews.
export const changesNothing = (cwd: string, args: readonly string[], runner: Runner) => onlyLooks(args) || standalone(cwd, runner);

export function onlyLooks(args: readonly string[]): boolean {
  const [name, action] = args;
  if (!name || ["doctor", "graph", "ready", "gates", "settings", "playbooks", "board", "list", "close-check"].includes(name)) return true;
  if (name === "plan" && (action === "show" || (action === "revise" && !revisionOptions(args.slice(5)).apply))) return true;
  if (name === "page") return args.includes("--json") && !args.includes("--serve");
  if (name === "card" && (action === "list" || action === "check")) return true;
  if (name === "question" && action === "list") return true;
  if (name === "claim" && action === "list") return true;
  if (name === "crew" && action === "direct") {
    const direct = direction(args.slice(2));
    return !!direct?.isPlan && onlyLooks(direct.command);
  }
  if (name === "crew") return crewAction(action)?.facts.changes === false;
  return name === "record" && action === "status";
}

function standalone(cwd: string, runner: Runner): boolean {
  if (gitRoot(cwd, (path) => !!lstatSync(path, { throwIfNoEntry: false }))) return false;
  const dir = gitAt(cwd, runner).out(["rev-parse", "--path-format=absolute", "--git-common-dir"], { env: { LC_ALL: "C" } });
  return !dir.ok && dir.reason.includes("not a git repository");
}

// Why the caller may not write now.
export type Refusal = (stateDir: string) => string | undefined;

export async function dispatchGuarded(cwd: string, args: readonly string[], runner: Runner,
  // Required, so that a new entry point has to decide.
  dispatch: () => Promise<string>, { refusal }: { refusal: Refusal | "none" }): Promise<string> {
  if (changesNothing(cwd, args, runner)) return dispatch();
  const dir = stateDir(gitAt(cwd, runner));
  const refused = !dir.ok ? dir.reason : refusal === "none" ? undefined : refusal(dir.value);
  const done = refused === undefined ? await guardedWrite(dispatch) : { ok: false as const, reason: refused };
  if (!done.ok) throw Error("writer protection: " + args.slice(0, 2).join(" ") + " · " + done.reason);
  return done.value;
}
