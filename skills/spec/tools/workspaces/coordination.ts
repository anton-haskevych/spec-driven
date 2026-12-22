import { EXCLUSIVE, forgetOwner, leaseState, LEGACY, recordOwner } from "./abandoned-lock";
import { acquire, admit, changed, held, ordinaryMarker, type LeaseMode as Mode, type LeaseOverlap } from "./lease-admission";
import { deadPublisher, publicationToken } from "./publication-token";
import { EditInProgress } from "./edit-marker";
import { awaitAdmission, contended, enclosingWriter, entered } from "./admission";
import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { acquireClaimLock, changeIfUnchanged, createExclusive, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { fullCommit } from "../core/commit";
import { gitAt, stateDir, stateDirIn } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";

export type { LeaseOverlap };
export type VerifyLease = () => Result<true>;

export function activeLegacyFile() {
  const owner = enclosingWriter.getStore();
  return owner?.verify().ok && (!owner.overlap || owner.overlap.scope.startsWith("prepare:")) ? owner.file : undefined;
}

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

// A controller and its worker can request a read at the same time. Wait only
// for admission. Once the callback starts, never replay it or its result.
export async function withWorkspaceReadLease<T>(
  projectDir: string, runner: Runner, action: (verify: VerifyLease) => Promise<Result<T>>,
): Promise<Result<T>> {
  return awaitAdmission("read workspace", () => withWorkspaceLease(projectDir, runner, action), undefined, 10000);
}

export type SealPublication = (publish: string, evidence: string) => boolean;

export function withPublicationLease<T>(projectDir: string, runner: Runner,
  action: (verify: VerifyLease, seal: SealPublication) => Promise<Result<T>>) {
  return withLease(projectDir, runner, "exclusive", (verify, _, seal) => action(verify, seal));
}

export async function withInterruptedPublication<T>(projectDir: string, runner: Runner, evidence: string,
  action: (verify: VerifyLease, publish: string) => Promise<Result<T>>): Promise<Result<T>> {
  const dir = leaseDirectory(projectDir, runner, false);
  if (!dir.ok) return dir;
  const file = join(dir.value, EXCLUSIVE);
  try {
    if (!lstatSync(file).isFile()) return changed;
    const token = readIfPresent(file);
    const [owner, publish] = token?.split(":") ?? [];
    if (!evidence || !owner || !publish || !fullCommit(publish) || token !== publicationToken(owner, publish, evidence)) return changed;
    const matches = () => {
      const current = leaseDirectory(projectDir, runner, false);
      const stat = lstatSync(file);
      return current.ok && current.value === dir.value && stat.isFile() && stat.nlink === 1 && readIfPresent(file) === token;
    };
    if (!matches() || !deadPublisher(owner, runner)) return held;
    const lock = acquireClaimLock(file, token);
    if (!lock) return held;
    try {
      const verify = () => lock.current() && matches() ? admit(dir.value, "exclusive") : changed;
      if (!verify().ok || !deadPublisher(owner, runner)) return held;
      const result = await action(verify, publish);
      if (!result.ok) return result;
      return verify().ok && lock.change() ? result : changed;
    } finally { lock.release(); }
  } catch { return changed; }
}

// Claude commands can overlap, including a nested write that outlives its dispatcher.
export function withLegacyLease<T>(
  projectDir: string, runner: Runner, action: (dir: string) => Promise<Result<T>>, overlap?: LeaseOverlap, recheck?: () => void,
): Promise<Result<T>> {
  return withLease(projectDir, runner, "legacy", (_, dir) => action(dir), overlap, recheck);
}

// Only the dispatcher owning this exact legacy token can nest an exclusive crew transaction.
export function withCrewLease<T>(
  projectDir: string, runner: Runner, action: (verifyLease: VerifyLease) => Promise<Result<T>>,
  overlap?: LeaseOverlap,
) {
  return withLease(projectDir, runner, "crew", action, overlap);
}

async function withLease<T>(
  projectDir: string, runner: Runner, mode: Mode,
  action: (verifyLease: VerifyLease, dir: string, seal: SealPublication) => Promise<Result<T>>, overlap?: LeaseOverlap, recheck?: () => void,
): Promise<Result<T>> {
  const nonce = crypto.randomUUID();
  const issuer = mode === "crew" && overlap ? activeLegacyFile()?.slice(-36) : undefined;
  let token: string = overlap ? (issuer ?? nonce) + "|" + overlap.scope : nonce;
  const dir = leaseDirectory(projectDir, runner, true);
  if (!dir.ok) return dir;
  const file = join(dir.value, mode !== "legacy" ? EXCLUSIVE : LEGACY + process.pid + "-" + nonce);
  try {
    if (!issuer) recordOwner(dir.value, nonce);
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
    if (!active || (mode === "crew" && enclosingWriter.getStore()?.verify().ok === false)) return changed;
    const current = leaseDirectory(projectDir, runner, false);
    try {
      active = current.ok && current.value === dir.value && lstatSync(file).isFile() && readIfPresent(file) === token;
    } catch {
      active = false;
    }
    return active ? { ok: true, value: true } : changed;
  };

  const seal: SealPublication = (publish, evidence) => {
    if (mode !== "exclusive" || !evidence || !fullCommit(publish) || token !== nonce || !verifyLease().ok) return false;
    const next = publicationToken("publish-" + process.pid + "-" + nonce, publish, evidence);
    if (!changeIfUnchanged(file, token, next)) return false;
    token = next;
    return verifyLease().ok;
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
    const execute = async () => entered(await action(verifyLease, dir.value, seal));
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
