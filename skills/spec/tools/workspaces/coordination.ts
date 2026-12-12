import { lstatSync, mkdirSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { createExclusive, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { gitAt, stateDir } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";

export type VerifyLease = () => Result<true>;

const changed = { ok: false, reason: "workspace lease changed; reconcile the pending operation before retrying" } as const;

function lockFile(projectDir: string, runner: Runner, create: boolean): Result<string> {
  try {
    const dir = stateDir(gitAt(projectDir, runner));
    if (!dir.ok) return dir;
    if (!isAbsolute(dir.value)) return changed;
    if (create) mkdirSync(dir.value, { recursive: true });
    if (!lstatSync(dir.value).isDirectory()) return changed;
    return { ok: true, value: join(realpathSync(dir.value), "workspace.lock") };
  } catch {
    return { ok: false, reason: "cannot verify workspace lease directory" };
  }
}

// An interrupted operation may still be running. Never expire its lease by age.
export async function withWorkspaceLease<T>(
  projectDir: string, runner: Runner, action: (verifyLease: VerifyLease) => Promise<Result<T>>,
): Promise<Result<T>> {
  const lock = lockFile(projectDir, runner, true);
  if (!lock.ok) return lock;
  const file = lock.value;
  const token = crypto.randomUUID();
  try {
    if (!createExclusive(file, token, token)) return { ok: false, reason: "workspace lease held; check the pending operation" };
  } catch {
    return { ok: false, reason: "cannot acquire workspace lease" };
  }

  let active = true;
  const verifyLease: VerifyLease = () => {
    if (!active) return changed;
    const current = lockFile(projectDir, runner, false);
    try {
      active = current.ok && current.value === file && lstatSync(file).isFile() && readIfPresent(file) === token;
    } catch {
      active = false;
    }
    return active ? { ok: true, value: true } : changed;
  };

  let result: Result<T>;
  let released = false;
  try {
    const held = verifyLease();
    result = held.ok ? await action(verifyLease) : held;
  } finally {
    const held = verifyLease();
    active = false;
    try {
      released = held.ok && removeIfUnchanged(file, token);
    } catch {
      released = false;
    }
  }
  return released ? result : changed;
}
