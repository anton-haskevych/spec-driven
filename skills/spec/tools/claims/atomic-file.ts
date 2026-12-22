import { crewLock, crewLockPath } from "./crew-lock";
import { existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { writeAtomically } from "../core/session-state";

const LOCK_SUFFIX = ".lock";
const LEFTOVER = /\.json\.(tmp-|lock$)/;
const LEFTOVER_AGE_MS = 60_000;

// link, not open(wx): readers never see a half-written claim.
export function createExclusive(file: string, text: string, sessionId: string): boolean {
  const temp = `${file}.tmp-${sessionId}`;
  writeFileSync(temp, text);
  try {
    linkSync(temp, file);
    return true;
  } catch (error) {
    if (errorCode(error) === "EEXIST") return false;
    throw error;
  } finally {
    rmSync(temp, { force: true });
  }
}

// Removal re-reads the file under a per-claim lock. Moving it away first and putting a changed one back
// could delete a claim another session created in between, leaving two sessions sure they won.
// A create never replaces a file, so under the lock the judged text can't change before the removal.
export function removeIfUnchanged(file: string, judgedText: string): boolean {
  return changeIfUnchanged(file, judgedText);
}

export function changeIfUnchanged(file: string, judgedText: string | undefined, replacement?: string): boolean {
  const lock = `${file}${LOCK_SUFFIX}`;
  // A process stopped in here must not leave a guard that nobody can take back.
  if (crewLockPath(file) || basename(file) === "workspace.lock") {
    const held = crewLock(lock);
    if (!held) return false;
    try { return held.current() && applyChange(file, judgedText, replacement); }
    finally { held.release(); }
  }
  if (!tryLock(lock)) return false;
  try {
    return applyChange(file, judgedText, replacement);
  } finally {
    rmdirSync(lock);
  }
}

function applyChange(file: string, judgedText?: string, replacement?: string): boolean {
  if (judgedText === undefined) return replacement !== undefined && createExclusive(file, replacement, crypto.randomUUID());
  if (readIfPresent(file) !== judgedText) return false;
  if (replacement === undefined) rmSync(file);
  else writeAtomically(file, replacement);
  return true;
}

export interface ClaimLock {
  current(): boolean;
  change(replacement?: string): boolean;
  release(): void;
}

export function acquireClaimLock(file: string, judgedText?: string): ClaimLock | undefined {
  const lock = `${file}${LOCK_SUFFIX}`;
  if (crewLockPath(file)) {
    const held = crewLock(lock);
    if (!held) return;
    return { ...held, change: replacement => held.current() && applyChange(file, judgedText, replacement) };
  }
  const token = crypto.randomUUID();
  if (!createExclusive(lock, token, token)) return;
  const current = () => !!lstatSync(lock, { throwIfNoEntry: false })?.isFile() && readIfPresent(lock) === token;
  return {
    current,
    change: (replacement) => current() && applyChange(file, judgedText, replacement),
    release: () => { if (current()) rmSync(lock); },
  };
}

export function tryLock(lock: string): boolean {
  try {
    mkdirSync(lock);
    return true;
  } catch (error) {
    if (errorCode(error) === "EEXIST") return false;
    throw error;
  }
}

// Not readTextIfExists: another session can rename the file away between its check and its read.
export function readIfPresent(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") return undefined;
    throw error;
  }
}

// Managed locks are token files. Only legacy empty lock directories are eligible for age-based cleanup.
export function sweepLeftovers(dir: string, now: Date): void {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (!LEFTOVER.test(name)) continue;
    const path = join(dir, name);
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (!entry || now.getTime() - entry.mtimeMs <= LEFTOVER_AGE_MS) continue;
    if (!name.endsWith(LOCK_SUFFIX)) rmSync(path, { recursive: true, force: true });
    else if (entry.isDirectory()) {
      try { rmdirSync(path); }
      catch (error) {
        if (!["ENOENT", "ENOTEMPTY", "ENOTDIR"].includes(errorCode(error) ?? "")) throw error;
      }
    }
  }
}

export function errorCode(error: unknown): string | undefined {
  return error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined;
}
