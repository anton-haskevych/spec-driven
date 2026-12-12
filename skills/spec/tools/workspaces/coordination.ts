import { lstatSync, mkdirSync, readdirSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { createExclusive, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { gitAt, stateDir } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";

export type VerifyLease = () => Result<true>;

const changed = { ok: false, reason: "workspace lease changed; reconcile the pending operation before retrying" } as const;
const held = { ok: false, reason: "workspace lease held; check the pending operation" } as const;
const EXCLUSIVE = "workspace.lock";
const LEGACY = "workspace.legacy-";
type Mode = "exclusive" | "legacy";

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
function admit(dir: string, mode: Mode): Result<true> {
  try {
    if (mode === "exclusive") {
      const pending = readdirSync(dir).find((name) => name.startsWith(LEGACY));
      if (pending) return { ok: false, reason: "finish or reconcile pending legacy work in spec-board/" + pending };
    } else if (lstatSync(join(dir, EXCLUSIVE), { throwIfNoEntry: false })) return held;
    return { ok: true, value: true };
  } catch { return changed; }
}

export function withWorkspaceLease<T>(
  projectDir: string, runner: Runner, action: (verifyLease: VerifyLease) => Promise<Result<T>>,
): Promise<Result<T>> {
  return withLease(projectDir, runner, "exclusive", action);
}

// Claude commands can overlap, including a nested write that outlives its dispatcher.
export function withLegacyLease<T>(
  projectDir: string, runner: Runner, action: (dir: string) => Promise<Result<T>>,
): Promise<Result<T>> {
  return withLease(projectDir, runner, "legacy", (_, dir) => action(dir));
}

async function withLease<T>(
  projectDir: string, runner: Runner, mode: Mode, action: (verifyLease: VerifyLease, dir: string) => Promise<Result<T>>,
): Promise<Result<T>> {
  const dir = leaseDirectory(projectDir, runner, true);
  if (!dir.ok) return dir;
  const token = crypto.randomUUID();
  const file = join(dir.value, mode === "exclusive" ? EXCLUSIVE : LEGACY + process.pid + "-" + token);
  try {
    if (!createExclusive(file, token, token)) return held;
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

  let result: Result<T>;
  let released = false;
  try {
    const admitted = verifyLease().ok ? admit(dir.value, mode) : changed;
    result = admitted.ok ? await action(verifyLease, dir.value) : admitted;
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
