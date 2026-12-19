import { deadPublisher, publicationToken } from "./publication-token";
import { activeEdit, EditInProgress } from "./edit-marker";
import { awaitAdmission, contention, contended, enclosingWriter, entered } from "./admission";
import { lstatSync, mkdirSync, readdirSync, realpathSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { acquireClaimLock, changeIfUnchanged, createExclusive, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { fullCommit } from "../core/commit";
import { gitAt, stateDir, stateDirIn } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";

export type VerifyLease = () => Result<true>;

const changed = { ok: false, reason: "workspace lease changed; reconcile the pending operation before retrying" } as const;
const held = contention("workspace lease held; check the pending operation");
const EXCLUSIVE = "workspace.lock";
const LEGACY = "workspace.legacy-";
export interface LeaseOverlap {
  scope: string;
  permits(other: string): boolean;
}

type Mode = "exclusive" | "legacy" | "crew";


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

// Each side publishes before looking for the other. Once admitted, it stays protected by its own
// file while later contenders back out. Even interrupted writes require explicit reconciliation.
function conflicts(file: string, overlap?: LeaseOverlap): boolean {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return false;
  if (!overlap || !stat.isFile()) return true;
  const token = readIfPresent(file);
  if (token === undefined) return false;
  const nonce = token.slice(0, 36);
  const name = basename(file);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(nonce)
    || token[36] !== "|") return true;
  if (name !== EXCLUSIVE && /^workspace\.legacy-[1-9][0-9]*-(.+)$/.exec(name)?.[1] !== nonce) return true;
  return !overlap.permits(token.slice(37));
}

function admit(dir: string, mode: Mode, overlap?: LeaseOverlap): Result<true> {
  try {
    if (mode !== "legacy") {
      const own = mode === "crew" ? enclosingWriter.getStore() : undefined;
      if (own && !own.verify().ok) return changed;
      let waiting: EditInProgress | ReturnType<typeof contention> | undefined;
      for (const pending of readdirSync(dir)) {
        const file = join(dir, pending);
        if (!pending.startsWith(LEGACY) || file === own?.file || !conflicts(file, overlap)) continue;
        const reason = "finish or reconcile pending legacy work in spec-board/" + pending;
        const nonce = /^workspace\.legacy-[1-9]\d*-([a-f0-9-]{36})$/.exec(pending)?.[1];
        const token = nonce && readIfPresent(file);
        if (mode === "crew" && overlap && token?.startsWith(nonce + "|edit:")) {
          const edit = activeEdit(dir, pending, token);
          if (edit) {
            waiting = edit;
            continue;
          }
        }
        if ((nonce && (token === nonce || token === undefined || (!overlap && token.startsWith(nonce + "|"))))
          || /\.(lock|tmp-[a-f0-9-]{36})$/.test(pending)) waiting ??= contention(reason);
        else return { ok: false, reason };
      }
      if (waiting) return waiting;
    } else if (conflicts(join(dir, EXCLUSIVE), overlap)) {
      const token = readIfPresent(join(dir, EXCLUSIVE));
      if (token === undefined) return held;
      if (!ordinaryMarker(join(dir, EXCLUSIVE))) return { ok: false, reason: "workspace lease held by interrupted or unknown publication" };
      return !overlap || overlap.scope.startsWith("prepare:") || !token.includes("|") && overlap.scope.startsWith("edit:")
        ? held : { ok: false, reason: held.reason };
    }
    return { ok: true, value: true };
  } catch { return changed; }
}

export function crewLeaseProblem(common: string, overlap?: LeaseOverlap) {
  const dir = stateDirIn(common);
  try {
    if (!lstatSync(dir, { throwIfNoEntry: false })) return;
    if (!ordinaryMarker(join(dir, EXCLUSIVE))) return held.reason;
    const result = admit(dir, "crew", overlap);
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

function ordinaryMarker(file: string) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return true;
  if (!stat.isFile()) return false;
  const value = readIfPresent(file);
  return value === undefined || /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}(?:\||$)/.test(value);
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
    if (!createExclusive(file, token, nonce))
      return ordinaryMarker(file) ? held : { ok: false, reason: "workspace lease held by interrupted or unknown publication" };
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
    } catch {
      released = false;
    }
  }
  return released ? result : changed;
}
