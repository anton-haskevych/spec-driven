import { lstatSync } from "node:fs";
import { hostname } from "node:os";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { acquireClaimLock, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import type { Runner } from "../core/run";
import { writerInstance } from "../core/writer-instance";
import { activeLegacyFile } from "./coordination";

export interface Launcher {
  host: string;
  pid: number;
  group: number;
  started: string;
  peers: string[];
  nonce: string;
  instance: string[];
  launchKey: string;
}

function processes(runner: Runner) {
  const read = runner.run(["ps", "-axo", "pid=,pgid=,ppid=,lstart="], { env: { LC_ALL: "C", TZ: "UTC" }, timeoutMs: 5000 });
  if (read.code !== 0 || read.stderr.trim()) return;
  const rows = new Map<number, { group: number; parent: number; started: string }>();
  for (const line of read.stdout.trim().split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/.exec(line);
    if (!m || !m[4] || rows.has(Number(m[1])) || !Number.isFinite(Date.parse(m[4]))) return;
    rows.set(Number(m[1]), { group: Number(m[2]), parent: Number(m[3]), started: m[4].trim() });
  }
  return rows.has(process.pid) ? rows : undefined;
}

export function identifyLauncher(repository: string, launchKey: string, runner: Runner): Launcher | undefined {
  const file = activeLegacyFile();
  if (!file || dirname(file) !== stateDirIn(repository)) return;
  const nonce = readIfPresent(file)?.split("|")[0];
  if (!nonce || basename(file) !== "workspace.legacy-" + process.pid + "-" + nonce) return;
  let rows;
  try { rows = processes(runner); }
  catch { return; }
  const own = rows?.get(process.pid);
  if (!rows || !own) return;
  const peers = [...rows].flatMap(([pid, row]) => row.group === own.group && pid !== process.pid && row.parent !== process.pid ? [pid + ":" + row.started] : []);
  return { host: hostname(), pid: process.pid, group: own.group, started: own.started, peers, nonce, instance: writerInstance(file), launchKey };
}

function abandoned(launcher: Launcher, runner: Runner) {
  const rows = processes(runner);
  if (!rows || rows.has(launcher.pid)) return false;
  // Placement commands inherit the launcher's process group. A new member may still be writing.
  for (const [pid, row] of rows) {
    if (pid !== process.pid && row.parent !== process.pid && row.group === launcher.group && !launcher.peers.includes(pid + ":" + row.started)) return false;
  }
  try { process.kill(launcher.pid, 0); return false; }
  catch (error) { return error instanceof Error && "code" in error && error.code === "ESRCH"; }
}

function launcherFile(repository: string, launcher: Launcher) {
  const { pid, nonce, instance } = launcher;
  if (launcher.host !== hostname() || !Number.isSafeInteger(pid) || pid <= 1 || pid === process.pid
    || !Number.isSafeInteger(launcher.group) || launcher.group <= 0 || !Number.isFinite(Date.parse(launcher.started))
    || !Array.isArray(launcher.peers) || !/^[a-f0-9-]{36}$/.test(nonce)
    || !Array.isArray(instance) || instance.length !== 4 || !instance.every(id => typeof id === "string" && /^\d+$/.test(id))) return;
  return stateDirIn(repository, "workspace.legacy-" + pid + "-" + nonce);
}

export function exitedPreparation(repository: string, launcher: Launcher, runner: Runner) {
  const file = launcherFile(repository, launcher);
  if (!file) return false;
  try {
    return abandoned(launcher, runner) && !lstatSync(file, { throwIfNoEntry: false }) && !lstatSync(file + ".lock", { throwIfNoEntry: false });
  } catch { return false; }
}

export function retireLauncher(repository: string, launcher: Launcher, runner: Runner, current: () => boolean, scopes: string[]) {
  const file = launcherFile(repository, launcher);
  if (!file) return false;
  const { nonce, instance } = launcher;
  try {
    const token = readIfPresent(file);
    if (token !== nonce && !scopes.some(scope => token === nonce + "|prepare:" + scope)) return false;
    const matches = () => readIfPresent(file) === token && lstatSync(file).nlink === 1 && isDeepStrictEqual(instance, writerInstance(file));
    if (!matches() || !abandoned(launcher, runner)) return false;
    const lock = acquireClaimLock(file, token);
    if (!lock) return false;
    try {
      if (!current() || !matches() || !abandoned(launcher, runner)) return false;
      const nested = join(dirname(file), "workspace.lock");
      const held = readIfPresent(nested);
      if (held !== undefined && (!scopes.some(scope => held === nonce + "|" + scope)
        || !lstatSync(nested).isFile() || lstatSync(nested).nlink !== 1 || !removeIfUnchanged(nested, held))) return false;
      return current() && matches() && lock.change();
    } finally { lock.release(); }
  } catch { return false; }
}
