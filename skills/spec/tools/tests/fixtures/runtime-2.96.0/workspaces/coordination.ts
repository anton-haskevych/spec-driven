import { AsyncLocalStorage } from "node:async_hooks";
import { lstatSync, mkdirSync, readdirSync, realpathSync } from "node:fs";
import { basename, isAbsolute, join } from "node:path";
import { acquireClaimLock, changeIfUnchanged, createExclusive, readIfPresent, removeIfUnchanged } from "../../../../claims/atomic-file";
import { fullCommit } from "../../../../core/commit";
import { gitAt, stateDir, stateDirIn } from "../../../../core/git";
import type { Result } from "../../../../core/result";
import type { Runner } from "../../../../core/run";

export type VerifyLease = () => Result<true>;

const changed = { ok: false, reason: "workspace lease changed; reconcile the pending operation before retrying" } as const;
const held = { ok: false, reason: "workspace lease held; check the pending operation" } as const;
const EXCLUSIVE = "workspace.lock";
const LEGACY = "workspace.legacy-";
export interface LeaseOverlap {
  scope: string;
  permits(other: string): boolean;
}

type Mode = "exclusive" | "legacy" | "crew";
const enclosingWriter = new AsyncLocalStorage<{ file: string; verify: VerifyLease; overlap?: LeaseOverlap }>();

export function activeLegacyFile() {
  const owner = enclosingWriter.getStore();
  return owner?.verify().ok && !owner.overlap ? owner.file : undefined;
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

function pendingWriter(dir: string, own?: string, overlap?: LeaseOverlap) {
  for (let attempt = 0; ; attempt++) {
    const pending = readdirSync(dir).find(name => name.startsWith(LEGACY) && join(dir, name) !== own
      && conflicts(join(dir, name), overlap));
    if (!overlap || !pending || attempt === 3 || !/\.(lock|tmp-[a-f0-9-]{36})$/.test(pending)) return pending;
    Bun.sleepSync(2 ** attempt);
  }
}

function admit(dir: string, mode: Mode, overlap?: LeaseOverlap): Result<true> {
  try {
    if (mode !== "legacy") {
      const own = mode === "crew" ? enclosingWriter.getStore() : undefined;
      if (own && !own.verify().ok) return changed;
      const pending = pendingWriter(dir, own?.file, overlap);
      if (pending) return { ok: false, reason: "finish or reconcile pending legacy work in spec-board/" + pending };
    } else if (conflicts(join(dir, EXCLUSIVE), overlap)) return held;
    return { ok: true, value: true };
  } catch { return changed; }
}

export function crewLeaseProblem(common: string, overlap?: LeaseOverlap) {
  const dir = stateDirIn(common);
  try {
    if (!lstatSync(dir, { throwIfNoEntry: false })) return;
    if (conflicts(join(dir, EXCLUSIVE))) return held.reason;
    const result = admit(dir, "crew", overlap);
    if (!result.ok) return result.reason;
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
  let entered = false;
  const deadline = Date.now() + 10000;
  for (;;) {
    const result = await withWorkspaceLease(projectDir, runner, verify => {
      entered = true;
      return action(verify);
    });
    if (entered || result !== held || Date.now() >= deadline) return result;
    await Bun.sleep(100);
  }
}

export type SealPublication = (publish: string, evidence: string) => boolean;

function publicationToken(owner: string, publish: string, evidence: string) {
  const digest = Bun.CryptoHasher.hash("sha256", JSON.stringify([owner, publish, evidence]), "hex");
  return [owner, publish, digest].join(":");
}

export function withPublicationLease<T>(projectDir: string, runner: Runner,
  action: (verify: VerifyLease, seal: SealPublication) => Promise<Result<T>>) {
  return withLease(projectDir, runner, "exclusive", (verify, _, seal) => action(verify, seal));
}

function deadPublisher(token: string, runner: Runner) {
  const match = /^publish-([1-9]\d*)-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.exec(token);
  if (!match) return false;
  const pid = Number(match[1]);
  if (!Number.isInteger(pid) || pid <= 1 || pid > 0x7fffffff) return false;
  const listed = runner.run(["ps", "-o", "pid=,lstart=", "-p", String(pid)], { timeoutMs: 5000 });
  if (listed.code !== 1 || listed.stdout.trim() || listed.stderr.trim()) return false;
  try { process.kill(pid, 0); return false; }
  catch (error) { return error instanceof Error && "code" in error && error.code === "ESRCH"; }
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
  projectDir: string, runner: Runner, action: (dir: string) => Promise<Result<T>>, overlap?: LeaseOverlap,
): Promise<Result<T>> {
  return withLease(projectDir, runner, "legacy", (_, dir) => action(dir), overlap);
}

// Only the dispatcher owning this exact legacy token can nest an exclusive crew transaction.
export function withCrewLease<T>(
  projectDir: string, runner: Runner, action: (verifyLease: VerifyLease) => Promise<Result<T>>,
  overlap?: LeaseOverlap,
) {
  return withLease(projectDir, runner, "crew", action, overlap);
}

async function acquireCrewMarker(file: string, token: string, nonce: string, pickup: LeaseOverlap) {
  for (let delay = 1; ; delay *= 2) {
    if (createExclusive(file, token, nonce)) return true;
    if (delay > 256 || conflicts(file, pickup)) return false;
    await Bun.sleep(delay);
  }
}

async function withLease<T>(
  projectDir: string, runner: Runner, mode: Mode,
  action: (verifyLease: VerifyLease, dir: string, seal: SealPublication) => Promise<Result<T>>, overlap?: LeaseOverlap,
): Promise<Result<T>> {
  const nonce = crypto.randomUUID();
  const issuer = mode === "crew" && overlap ? activeLegacyFile()?.slice(-36) : undefined;
  let token: string = overlap ? (issuer ?? nonce) + "|" + overlap.scope : nonce;
  const dir = leaseDirectory(projectDir, runner, true);
  if (!dir.ok) return dir;
  const file = join(dir.value, mode !== "legacy" ? EXCLUSIVE : LEGACY + process.pid + "-" + nonce);
  try {
    const pickup = mode === "crew" && overlap && enclosingWriter.getStore()?.overlap;
    if (pickup ? !await acquireCrewMarker(file, token, nonce, pickup) : !createExclusive(file, token, nonce)) return held;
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
  let result: Result<T>;
  let released = false;
  try {
    const admitted = verifyLease().ok ? admit(dir.value, mode, overlap) : changed;
    const execute = () => action(verifyLease, dir.value, seal);
    result = !admitted.ok ? admitted : mode === "legacy"
      ? await enclosingWriter.run({ file, verify: verifyLease, overlap }, execute) : await execute();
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
