import { awaitAdmission } from "../workspaces/admission";
import { recordPickup } from "../crew/pickup-evidence";
import type { Seamed } from "../core/git-seams";
import { specScope } from "../crew/spec-scope";
import { editScope } from "../crew/edit-scope";
import type { WorkerReservation } from "../crew/worker-ownership";
import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { StoredSessionClaim } from "../claims/document";
import { readClaimDocuments } from "../claims/read-documents";
import { gitAt, stateDir } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { gitRoot } from "../core/spec-folders";
import { olderThanHub } from "../hub/open";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { takeClearedNotices } from "../workspaces/abandoned-lock";
import { withLegacyLease, type LeaseOverlap } from "../workspaces/coordination";

const UNSAFE = "unsafe or unreadable writer state; preserve work and restart with a compatible installation";

type ClaimGuard = (claim: StoredSessionClaim) => boolean;

function checkState(dir: string, protectedClaim?: ClaimGuard): string | undefined {
  const old = olderThanHub();
  if (old) return old;
  const path = join(dir, "claims");
  const folder = lstatSync(path, { throwIfNoEntry: false });
  if (!folder) return;
  if (!folder.isDirectory() || readdirSync(path, { withFileTypes: true }).some((file) => file.name.endsWith(".json") && !file.isFile())) {
    return UNSAFE;
  }
  const claims = readClaimDocuments(path, CLAUDE_CODE_SOURCE);
  if (!claims.ok) return claims.reason;
  if (claims.value.some(({ record }) => Object.hasOwn(record, "schemaVersion"))) {
    return "qualified claims remain here, restart through the managed entry";
  }
  if (protectedClaim && claims.value.some(({ claim }) => protectedClaim(claim))) return "worktree or branch now claimed";
}

function stateRefusal(dir: string, protectedClaim?: ClaimGuard): string | undefined {
  try { return checkState(dir, protectedClaim); }
  catch { return UNSAFE; }
}

export function legacyWriterRefusal(cwd: string, runner: Runner, protectedClaim?: ClaimGuard): string | undefined {
  const dir = stateDir(gitAt(cwd, runner));
  return dir.ok ? stateRefusal(dir.value, protectedClaim) : dir.reason;
}

interface Pickup {
  reservation?: WorkerReservation;
  overlap: LeaseOverlap;
  current(dir: string): boolean;
}

// Why the caller may not write now. It runs under the lease, on entry and again when a suspended writer resumes.
export type Refusal = (stateDir: string) => string | undefined;

interface Effect {
  pickup?: Pickup;
  scope?(): LeaseOverlap | undefined;
  operation?: string;
  refusal?: Refusal;
}

export async function legacyEffect<T>(cwd: string, runner: Runner, action: () => Promise<T>, effect: Effect = {}): Promise<Result<T>> {
  const { pickup, scope = () => pickup?.overlap, operation = "board write", refusal: refuse } = effect;
  const dir = stateDir(gitAt(cwd, runner));
  if (!dir.ok) return dir;
  const old = olderThanHub();
  if (old) return { ok: false, reason: old };
  return awaitAdmission(operation, () => {
    const overlap = scope();
    const recheck = () => {
      const refusal = stateRefusal(dir.value);
      if (refusal || (pickup && !pickup.current(dir.value)) || overlap?.scope !== scope()?.scope)
        throw Error(refusal ?? "assignment or writer scope changed");
      const refused = refuse?.(dir.value);
      if (refused) throw Error(refused);
    };
    return withLegacyLease<T>(cwd, runner, async (leased) => {
      const reason = stateRefusal(leased);
      if (reason) return { ok: false, reason };
      if (pickup && !pickup.current(leased)) return { ok: false, reason: "assignment changed" };
      const refused = refuse?.(leased);
      if (refused) return { ok: false, reason: refused };
      return { ok: true, value: await action() };
    }, overlap, recheck);
  });
}

// Whether a command only looks. Whoever runs one needs no lease and no crews.
export const changesNothing = (cwd: string, args: readonly string[], runner: Runner) => observation(args) || standalone(cwd, runner);

function observation(args: readonly string[]): boolean {
  const [name, action] = args;
  if (!name || ["doctor", "graph", "ready", "gates", "settings", "playbooks", "board", "list", "close-check"].includes(name)) return true;
  if (name === "plan" && (action === "show" || (action === "revise" && !args.includes("--apply")))) return true;
  if (name === "page") return args.includes("--json") && !args.includes("--serve");
  if (name === "card" && (action === "list" || action === "check")) return true;
  if (name === "question" && action === "list") return true;
  if (name === "crew" && action === "direct") return args[2] === "--spec" && args[5] === "plan" && observation(args.slice(5));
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
  binding?: Pickup | { effect: WorkerReservation };
  ports?: Seamed;
}

export async function dispatchLegacy(cwd: string, args: readonly string[], runner: Runner,
  dispatch: (assigned?: string, worker?: WorkerReservation) => Promise<string>, { refusal, binding, ports }: Dispatch): Promise<string> {
  const pickup = binding && "overlap" in binding ? binding : undefined;
  const attempt = binding && ("effect" in binding ? binding.effect : binding.reservation);
  if (!pickup && !attempt && changesNothing(cwd, args, runner)) return dispatch();
  let entered = false;
  const result = await legacyEffect(cwd, runner, () => {
    if (attempt && !(attempt.source.runtime === "codex" && args[0] === "context" && args[1] === "execute"))
      recordPickup(attempt, "entered");
    entered = true;
    return dispatch(pickup ? cwd : undefined, pickup?.reservation);
  }, {
    pickup, operation: args.slice(0, 2).join(" "), ...(refusal !== "none" && { refusal }),
    scope: () => pickup?.overlap ?? specScope(cwd, args, runner) ?? editScope(cwd, args, { ...ports, runner }),
  });
  if (!result.ok) {
    if (!entered && pickup?.reservation && result.reason.includes("workspace lease held")) recordPickup(pickup.reservation, "refused");
    const stage = pickup && !entered ? "worker pickup refused before dispatch: " : "";
    throw Error(["writer protection: " + stage + args.slice(0, 2).join(" ") + " · " + result.reason, ...clearedLocks(args)].join("\n"));
  }
  return [...clearedLocks(args), result.value].join("\n");
}
