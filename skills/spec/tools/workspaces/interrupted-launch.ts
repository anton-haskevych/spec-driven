import { lstatSync } from "node:fs";
import { hostname } from "node:os";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { acquireClaimLock, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import type { Runner } from "../core/run";
import { writerInstance } from "../core/writer-instance";
import { ownerIn, ownerNow, processTable, type Owner } from "./abandoned-lock";
import { activeLegacyFile } from "./coordination";

export interface Launcher extends Owner {
  nonce: string;
  instance: string[];
  launchKey: string;
}

export function identifyLauncher(repository: string, launchKey: string, runner: Runner): Launcher | undefined {
  const file = activeLegacyFile();
  if (!file || dirname(file) !== stateDirIn(repository)) return;
  const nonce = readIfPresent(file)?.split("|")[0];
  if (!nonce || basename(file) !== "workspace.legacy-" + process.pid + "-" + nonce) return;
  let rows;
  try { rows = processTable(runner); }
  catch { return; }
  const own = rows && ownerIn(rows);
  if (!own) return;
  return { ...own, nonce, instance: writerInstance(file), launchKey };
}

const abandoned = (launcher: Launcher, runner: Runner) => ownerNow(launcher, runner).kind === "abandoned";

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
