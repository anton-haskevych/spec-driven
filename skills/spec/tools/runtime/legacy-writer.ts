import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { StoredSessionClaim } from "../claims/document";
import { readClaimDocuments } from "../claims/read-documents";
import { gitAt, stateDir } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { gitRoot } from "../core/spec-folders";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { writerFloorRefusal } from "./writer-protection";

const UNSAFE = "unsafe or unreadable writer state; preserve work and restart with a compatible installation";

type ClaimGuard = (claim: StoredSessionClaim) => boolean;

function checkState(dir: string, protectedClaim?: ClaimGuard): string | undefined {
  const refusal = writerFloorRefusal(dir);
  if (refusal) return refusal;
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

export function legacyWriterRefusal(cwd: string, runner: Runner, protectedClaim?: ClaimGuard): string | undefined {
  const dir = stateDir(gitAt(cwd, runner));
  if (!dir.ok) return dir.reason;
  try { return checkState(dir.value, protectedClaim); }
  catch { return UNSAFE; }
}

export async function legacyEffect<T>(cwd: string, runner: Runner, action: () => Promise<T>): Promise<Result<T>> {
  const reason = legacyWriterRefusal(cwd, runner);
  return reason ? { ok: false, reason } : { ok: true, value: await action() };
}

function observation([name, action]: readonly string[]): boolean {
  if (!name || ["doctor", "graph", "ready", "gates", "settings", "playbooks", "board", "list", "page", "close-check"].includes(name)) return true;
  if (name === "card" && (action === "list" || action === "check")) return true;
  if (name === "question" && action === "list") return true;
  return name === "record" && action === "status";
}

function standalone(cwd: string, runner: Runner): boolean {
  if (gitRoot(cwd, (path) => !!lstatSync(path, { throwIfNoEntry: false }))) return false;
  const dir = gitAt(cwd, runner).out(["rev-parse", "--path-format=absolute", "--git-common-dir"], { env: { LC_ALL: "C" } });
  return !dir.ok && dir.reason.includes("not a git repository");
}

export async function dispatchLegacy(cwd: string, args: readonly string[], runner: Runner, dispatch: () => Promise<string>): Promise<string> {
  if (observation(args) || standalone(cwd, runner)) return dispatch();
  const result = await legacyEffect(cwd, runner, dispatch);
  if (!result.ok) throw Error("writer protection: " + result.reason);
  return result.value;
}
