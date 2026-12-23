import { EXCLUSIVE, forgetOwner, leaseState, LEGACY, recordOwner } from "./abandoned-lock";
import { acquire, admit, changed, held, ordinaryMarker, type LeaseMode as Mode, type LeaseOverlap } from "./lease-admission";
import { EditInProgress } from "./edit-marker";
import { awaitAdmission, contended, enclosingWriter, entered } from "./admission";
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { createExclusive, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { gitAt, stateDir, stateDirIn } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";

export type { LeaseOverlap };
export type VerifyLease = () => Result<true>;

export function scopedLegacyWriter() {
  return enclosingWriter.getStore()?.overlap?.scope;
}

function leaseDirectory(projectDir: string, runner: Runner, create: boolean): Result<string> {
  try {
    const dir = stateDir(gitAt(projectDir, runner));
    if (!dir.ok) return dir;
    if (!isAbsolute(dir.value)) return changed;
    if (create) mkdirSync(dir.value, { recursive: true });
    if (!lstatSync(dir.value).isDirectory()) return changed;
    return { ok: true, value: realpathSync(dir.value) };
  } catch {
    return { ok: false, reason: "cannot verify workspace lease directory" };
  }
}

export function crewLeaseProblem(common: string, overlap?: LeaseOverlap) {
  const dir = stateDirIn(common);
  try {
    if (!lstatSync(dir, { throwIfNoEntry: false })) return;
    if (!ordinaryMarker(join(dir, EXCLUSIVE))) return held.reason;
    const result = admit(dir, "crew", overlap, leaseState);
    if (result instanceof EditInProgress) return result;
    if (!result.ok && !contended(result)) return result.reason;
  } catch { return changed.reason; }
}

export function withWorkspaceLease<T>(
  projectDir: string, runner: Runner, action: (verifyLease: VerifyLease) => Promise<Result<T>>,
): Promise<Result<T>> {
  return withLease(projectDir, runner, "exclusive", action);
}

// Claude commands can overlap, including a nested write that outlives its dispatcher.
export function withLegacyLease<T>(
  projectDir: string, runner: Runner, action: (dir: string) => Promise<Result<T>>, overlap?: LeaseOverlap, recheck?: () => void,
): Promise<Result<T>> {
  return withLease(projectDir, runner, "legacy", (_, dir) => action(dir), overlap, recheck);
}

async function withLease<T>(
  projectDir: string, runner: Runner, mode: Mode,
  action: (verifyLease: VerifyLease, dir: string) => Promise<Result<T>>, overlap?: LeaseOverlap, recheck?: () => void,
): Promise<Result<T>> {
  const nonce = crypto.randomUUID();
  const token = overlap ? nonce + "|" + overlap.scope : nonce;
  const dir = leaseDirectory(projectDir, runner, true);
  if (!dir.ok) return dir;
  const file = join(dir.value, mode !== "legacy" ? EXCLUSIVE : LEGACY + process.pid + "-" + nonce);
  try {
    recordOwner(dir.value, nonce);
    const refused = acquire(dir.value, file, token, nonce);
    if (refused) {
      forgetOwner(dir.value, nonce);
      return refused;
    }
  } catch {
    return { ok: false, reason: "cannot acquire workspace lease" };
  }

  let active = true;
  const verifyLease: VerifyLease = () => {
    if (!active) return changed;
    const current = leaseDirectory(projectDir, runner, false);
    try {
      active = current.ok && current.value === dir.value && lstatSync(file).isFile() && readIfPresent(file) === token;
    } catch {
      active = false;
    }
    return active ? { ok: true, value: true } : changed;
  };

  async function suspend<R>(observe: () => Promise<R>) {
    if (!verifyLease().ok || !removeIfUnchanged(file, token)) throw Error(changed.reason);
    active = false;
    const value = await enclosingWriter.exit(observe);
    const resumed = await awaitAdmission("resume writer", async () => {
      if (!createExclusive(file, token, nonce)) return changed;
      active = true;
      const valid = verifyLease().ok ? admit(dirPath, "legacy", overlap) : changed;
      if (valid.ok || !removeIfUnchanged(file, token)) return valid.ok ? valid : changed;
      active = false;
      return valid;
    });
    if (!resumed.ok) throw Error(resumed.reason);
    recheck?.();
    return value;
  }
  const dirPath = dir.value;
  let result: Result<T>;
  let released: boolean;
  try {
    const admitted = verifyLease().ok ? admit(dir.value, mode, overlap) : changed;
    const execute = async () => entered(await action(verifyLease, dir.value));
    result = !admitted.ok ? admitted : mode === "legacy"
      ? await enclosingWriter.run({ file, verify: verifyLease, overlap, suspend }, execute) : await execute();
  } finally {
    const owned = verifyLease();
    active = false;
    try {
      released = owned.ok && removeIfUnchanged(file, token);
      if (released || readIfPresent(file) !== token) forgetOwner(dir.value, nonce);
    } catch {
      released = false;
    }
  }
  return released ? result : changed;
}
