import { awaitAdmission } from "../workspaces/admission";
import type { Seamed } from "../core/git-seams";
import { specScope } from "../crew/spec-scope";
import { editScope } from "../crew/edit-scope";
import { lstatSync } from "node:fs";
import type { Claim } from "../claims/claim";
import { claimsHere } from "../claims/on-this-computer";
import { gitAt, stateDir } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { gitRoot } from "../core/spec-folders";
import { olderThanHub } from "../hub/open";
import { takeClearedNotices } from "../workspaces/abandoned-lock";
import { withLegacyLease, type LeaseOverlap } from "../workspaces/coordination";

type ClaimGuard = (claim: Claim) => boolean;

export function legacyWriterRefusal(cwd: string, runner: Runner, protectedClaim?: ClaimGuard): string | undefined {
  const old = olderThanHub();
  if (old || !protectedClaim) return old;
  const claims = claimsHere(gitAt(cwd, runner));
  if (!claims.ok) return claims.reason;
  return claims.value.some(protectedClaim) ? "worktree or branch now claimed" : undefined;
}

// Why the caller may not write now. It runs under the lease, on entry and again when a suspended writer resumes.
export type Refusal = (stateDir: string) => string | undefined;

interface Effect {
  scope?(): LeaseOverlap | undefined;
  operation?: string;
  refusal?: Refusal;
}

export async function legacyEffect<T>(cwd: string, runner: Runner, action: () => Promise<T>, effect: Effect = {}): Promise<Result<T>> {
  const { scope = () => undefined, operation = "board write", refusal: refuse } = effect;
  const dir = stateDir(gitAt(cwd, runner));
  if (!dir.ok) return dir;
  const old = olderThanHub();
  if (old) return { ok: false, reason: old };
  return awaitAdmission(operation, () => {
    const overlap = scope();
    const recheck = () => {
      const refusal = olderThanHub();
      if (refusal || overlap?.scope !== scope()?.scope)
        throw Error(refusal ?? "writer scope changed");
      const refused = refuse?.(dir.value);
      if (refused) throw Error(refused);
    };
    return withLegacyLease<T>(cwd, runner, async (leased) => {
      const newer = olderThanHub();
      if (newer) return { ok: false, reason: newer };
      const refused = refuse?.(leased);
      if (refused) return { ok: false, reason: refused };
      return { ok: true, value: await action() };
    }, overlap, recheck);
  });
}

// Whether a command only looks. Whoever runs one needs no lease and no crews.
export const changesNothing = (cwd: string, args: readonly string[], runner: Runner) => onlyLooks(args) || standalone(cwd, runner);

export function onlyLooks(args: readonly string[]): boolean {
  const [name, action] = args;
  if (!name || ["doctor", "graph", "ready", "gates", "settings", "playbooks", "board", "list", "close-check"].includes(name)) return true;
  if (name === "plan" && (action === "show" || (action === "revise" && !args.includes("--apply")))) return true;
  if (name === "page") return args.includes("--json") && !args.includes("--serve");
  if (name === "card" && (action === "list" || action === "check")) return true;
  if (name === "question" && action === "list") return true;
  if (name === "claim" && action === "list") return true;
  if (name === "crew" && action === "direct") return args[2] === "--spec" && args[5] === "plan" && onlyLooks(args.slice(5));
  if (name === "crew" && ["wait", "board", "check", "overseer"].includes(action ?? "")) return true;
  return name === "record" && action === "status";
}

function standalone(cwd: string, runner: Runner): boolean {
  if (gitRoot(cwd, (path) => !!lstatSync(path, { throwIfNoEntry: false }))) return false;
  const dir = gitAt(cwd, runner).out(["rev-parse", "--path-format=absolute", "--git-common-dir"], { env: { LC_ALL: "C" } });
  return !dir.ok && dir.reason.includes("not a git repository");
}

// People read what these print. Other commands' output is parsed.
function clearedLocks([name, action]: readonly string[]): string[] {
  const cleared = takeClearedNotices();
  return name === "crew" && ["start", "continue", "release", "resume", "tick", "launch"].includes(action ?? "") ? cleared : [];
}

interface Dispatch {
  // Required, so that a new entry point has to decide.
  refusal: Refusal | "none";
  ports?: Seamed;
}

export async function dispatchLegacy(cwd: string, args: readonly string[], runner: Runner,
  dispatch: () => Promise<string>, { refusal, ports }: Dispatch): Promise<string> {
  if (changesNothing(cwd, args, runner)) return dispatch();
  const result = await legacyEffect(cwd, runner, dispatch, {
    operation: args.slice(0, 2).join(" "), ...(refusal !== "none" && { refusal }),
    scope: () => specScope(cwd, args, runner) ?? editScope(cwd, args, { ...ports, runner }),
  });
  if (!result.ok) {
    throw Error(["writer protection: " + args.slice(0, 2).join(" ") + " · " + result.reason, ...clearedLocks(args)].join("\n"));
  }
  return [...clearedLocks(args), result.value].join("\n");
}
