import type { Env } from "../core/env";
import { spawn } from "node:child_process";
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { crewLock } from "../claims/crew-lock";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { probeProcess, readText } from "../core/pid-file";
import type { Result } from "../core/result";
import { writeAtomically } from "../core/session-state";
import { forgetOwner, recordedState, recordOwner } from "../workspaces/owner-record";

export type Spawner = (argv: readonly string[], options: { cwd: string; logFile: string; pruneToken?: string; env?: Env }) => number | undefined;

// detached = setsid: closing the session's tab must not kill a removal halfway; no pipe back, so the caller returns at once.
export const detachedSpawner: Spawner = (argv, { cwd, logFile, pruneToken, env: changes }) => {
  const [command, ...rest] = argv;
  if (!command) return undefined;
  const log = openSync(logFile, "w");
  try {
    const env = { ...process.env, ...changes, ...(pruneToken && { SPEC_PRUNE_TOKEN: pruneToken }) };
    const child = spawn(command, rest, { cwd, env, detached: true, stdio: ["ignore", log, log] });
    // A failed spawn can emit error asynchronously after returning no PID.
    if (child.pid === undefined) child.once("error", () => {});
    child.unref();
    return child.pid;
  } finally { closeSync(log); }
};

// Without a spec: the finished folders of all of them.
export function backgroundPruneArgv(spec?: string): string[] {
  return [process.execPath, join(import.meta.dir, "..", "spec.ts"), "trees", "prune", "--auto", "--wait", ...spec === undefined ? [] : ["--spec", spec]];
}

const BUSY = "Pruning merged trees: still running from an earlier handoff";
const UNKNOWN = "trees: earlier prune state uncertain";
const uncertain = (why: string) => UNKNOWN + " · " + why + ". This cleanup waits, nothing else does.";
const STALE = "trees: prune reservation changed, stopping cleanup";
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

interface PruneRun { dir: string; token: string }

function files(dir: string) {
  return { pid: join(dir, "running.pid"), job: join(dir, "running.json"), last: join(dir, "last.txt"), log: join(dir, "last.log") };
}

type Files = ReturnType<typeof files>;

function transition<T>(dir: string, change: (paths: Files) => Result<T>): Result<T> {
  const path = join(dir, "running.lock");
  try {
    mkdirSync(dir, { recursive: true });
    // Names its process, so one stopped in here is taken back. Older versions make a folder of this name.
    let lock = crewLock(path);
    for (let retry = 0; !lock; retry++, lock = crewLock(path)) {
      if (retry >= 25) return { ok: false, reason: uncertain("another command is changing " + path) };
      Bun.sleepSync(2);
    }
    try { return change(files(dir)); }
    finally { lock.release(); }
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

interface Job { token: string; state: string; pid?: number }

// Older versions compare the exact text, so anything else is unknown.
function readJob(raw: string): Job | undefined {
  const saved = parseJson(raw);
  if (!isRecord(saved) || typeof saved.token !== "string" || !TOKEN.test(saved.token)) return;
  const pid = typeof saved.pid === "number" ? saved.pid : undefined;
  const state = (["pending", "launched", "running"] as const).find(each => raw === job(saved.token as string, each, pid));
  return state && { token: saved.token, state, pid };
}

// Whoever moved a job last recorded itself under the job's token: the launching command while it is pending, the
// cleanup once it runs. After a launch that command is expected to end, so its exit says nothing there.
function clearExitedJob(dir: string, paths: Files): string | undefined {
  const raw = receipt(paths.job);
  const prior = raw === undefined ? undefined : readJob(raw);
  const owner = prior && prior.state !== "launched" ? recordedState(dir, prior.token) : undefined;
  if (prior && owner?.kind === "abandoned") {
    rmSync(paths.job);
    rmSync(paths.pid, { force: true });
    forgetOwner(dir, prior.token);
    return;
  }
  const unknown = owner?.kind === "held" ? uncertain(owner.reason) : UNKNOWN;
  const text = receipt(paths.pid)?.trim();
  if (text === undefined) return raw === undefined ? undefined : unknown;
  const pid = Number(text);
  if (!validPid(pid) || String(pid) !== text) return UNKNOWN;
  const state = probeProcess(pid);
  if (state !== "gone") return state === "alive" ? BUSY : UNKNOWN;
  if (raw !== undefined) {
    if (prior?.state !== "launched" || prior.pid !== pid) return unknown;
    forgetOwner(dir, prior.token);
  }
  rmSync(paths.pid);
}

function reserve(dir: string, foreground: boolean): Result<PruneRun> {
  return transition(dir, (paths) => {
    const reason = clearExitedJob(dir, paths);
    if (reason) return { ok: false, reason };
    const token = crypto.randomUUID();
    recordOwner(dir, token);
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
    recordOwner(dir, token);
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
    forgetOwner(run.dir, run.token);
  }) ?? summary;
}
