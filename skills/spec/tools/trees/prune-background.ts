import { spawn } from "node:child_process";
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, rmdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { errorCode, tryLock } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { readText } from "../core/pid-file";
import type { Result } from "../core/result";
import { writeAtomically } from "../core/session-state";

export type Spawner = (argv: readonly string[], options: { cwd: string; logFile: string; pruneToken?: string }) => number | undefined;

// detached = setsid: closing the session's tab must not kill a removal halfway; no pipe back, so the caller returns at once.
export const detachedSpawner: Spawner = (argv, { cwd, logFile, pruneToken }) => {
  const [command, ...rest] = argv;
  if (!command) return undefined;
  const log = openSync(logFile, "w");
  try {
    const env = pruneToken ? { ...process.env, SPEC_PRUNE_TOKEN: pruneToken } : process.env;
    const child = spawn(command, rest, { cwd, env, detached: true, stdio: ["ignore", log, log] });
    // A failed spawn can emit error asynchronously after returning no PID.
    if (child.pid === undefined) child.once("error", () => {});
    child.unref();
    return child.pid;
  } finally { closeSync(log); }
};

export function backgroundPruneArgv(spec: string): string[] {
  return [process.execPath, join(import.meta.dir, "..", "spec.ts"), "trees", "prune", "--auto", "--wait", "--spec", spec];
}

const BUSY = "Pruning merged trees: still running from an earlier handoff";
const UNKNOWN = "trees: earlier prune state uncertain, check the job before retrying";
const STALE = "trees: prune reservation changed, stopping cleanup";
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

interface PruneRun { dir: string; token: string }

function files(dir: string) {
  return { pid: join(dir, "running.pid"), job: join(dir, "running.json"), last: join(dir, "last.txt"), log: join(dir, "last.log") };
}

type Files = ReturnType<typeof files>;

function transition<T>(dir: string, change: (paths: Files) => Result<T>): Result<T> {
  const lock = join(dir, "running.lock");
  try {
    mkdirSync(dir, { recursive: true });
    for (let retry = 0; !tryLock(lock); retry++) {
      if (retry >= 25) return { ok: false, reason: UNKNOWN };
      Bun.sleepSync(2);
    }
    try { return change(files(dir)); }
    finally { rmdirSync(lock); }
  } catch { return { ok: false, reason: UNKNOWN }; }
}

function receipt(path: string): string | undefined {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile()) throw Error(UNKNOWN);
  return readFileSync(path, "utf8");
}

function job(token: string, state: "pending" | "launched" | "running", pid?: number): string {
  return JSON.stringify({ schemaVersion: 1, token, state, pid });
}

function validPid(pid: number | undefined): pid is number {
  return pid !== undefined && Number.isInteger(pid) && pid > 0 && pid <= 2_147_483_647;
}

// After admission descendants can outlive their parent, so its exit cannot release the slot.
function clearExitedLaunch(paths: Files): string | undefined {
  const raw = receipt(paths.job);
  const text = receipt(paths.pid)?.trim();
  if (text === undefined) return raw === undefined ? undefined : UNKNOWN;
  const pid = Number(text);
  if (!validPid(pid) || String(pid) !== text) return UNKNOWN;
  try {
    process.kill(pid, 0);
    return BUSY;
  } catch (cause) {
    if (errorCode(cause) !== "ESRCH") return UNKNOWN;
  }
  if (raw !== undefined) {
    const prior = parseJson(raw);
    if (!isRecord(prior) || typeof prior.token !== "string" || !TOKEN.test(prior.token) || raw !== job(prior.token, "launched", pid)) return UNKNOWN;
  }
  rmSync(paths.pid);
}

function reserve(dir: string, foreground: boolean): Result<PruneRun> {
  return transition(dir, (paths) => {
    const reason = clearExitedLaunch(paths);
    if (reason) return { ok: false, reason };
    const token = crypto.randomUUID();
    writeAtomically(paths.job, foreground ? job(token, "running", process.pid) : job(token, "pending"));
    if (foreground) writeAtomically(paths.pid, String(process.pid));
    return { ok: true, value: { dir, token } };
  });
}

export function startBackgroundPrune(projectDir: string, dir: string, spawner: Spawner, argv: readonly string[]): string {
  const { last, log } = files(dir);
  const previous = readText(last);
  const lastRun = previous ? ` · last run: ${previous}` : "";
  const reserved = reserve(dir, false);
  if (!reserved.ok) return reserved.reason + lastRun;
  const { token } = reserved.value;
  let started: number | undefined;
  try { started = spawner(argv, { cwd: projectDir, logFile: log, pruneToken: token }); }
  catch { return UNKNOWN + lastRun; }
  if (!validPid(started)) return UNKNOWN + lastRun;
  const acknowledged = transition(dir, (paths) => {
    // The child may have already joined or even finished and been replaced.
    if (receipt(paths.job) === job(token, "pending") && receipt(paths.pid) === undefined) {
      writeAtomically(paths.job, job(token, "launched", started));
      writeAtomically(paths.pid, String(started));
    }
    return { ok: true, value: undefined };
  });
  if (!acknowledged.ok) return acknowledged.reason + lastRun;
  return `Pruning merged trees in the background${lastRun}`;
}

export function beginPruneRun(dir: string, token: string | undefined): Result<PruneRun> {
  if (token === undefined) return reserve(dir, true);
  if (!TOKEN.test(token)) return { ok: false, reason: STALE };
  return transition(dir, (paths) => {
    const raw = receipt(paths.job);
    const pid = receipt(paths.pid);
    const pending = raw === job(token, "pending") && pid === undefined;
    const launched = raw === job(token, "launched", process.pid) && pid === String(process.pid);
    if (!pending && !launched) return { ok: false, reason: STALE };
    writeAtomically(paths.job, job(token, "running", process.pid));
    if (pending) writeAtomically(paths.pid, String(process.pid));
    return { ok: true, value: { dir, token } };
  });
}

function withPruneOwner(run: PruneRun, action?: (paths: Files) => void): string | undefined {
  const result = transition(run.dir, (paths) => {
    if (receipt(paths.job) !== job(run.token, "running", process.pid) || receipt(paths.pid) !== String(process.pid)) {
      return { ok: false, reason: STALE };
    }
    action?.(paths);
    return { ok: true, value: undefined };
  });
  return result.ok ? undefined : result.reason;
}

export function pruneRunRefusal(run: PruneRun): string | undefined {
  return withPruneOwner(run);
}

export function recordPruneRun(run: PruneRun, summary: string): string {
  return withPruneOwner(run, (paths) => {
    writeAtomically(paths.last, summary);
    rmSync(paths.pid);
    rmSync(paths.job);
  }) ?? summary;
}
