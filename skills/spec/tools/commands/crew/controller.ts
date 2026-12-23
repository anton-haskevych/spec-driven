import { observeControl } from "../../crew/run-authority";
import { mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createExclusive, readIfPresent, removeIfUnchanged } from "../../claims/atomic-file";
import { probeProcess } from "../../core/pid-file";
import { runFileStore, type CrewDeps, type RunFileStore } from "../../crew/deps";
import { controllerToken, parseRunFile } from "../../crew/run-state";
import { SPEC_NAME } from "../../launch/title";
import { ownSessionId } from "../../sessions/own";

export const changed = "Crew controller changed. Observe the selected run again.";

const lockPath = (store: RunFileStore) => join(dirname(dirname(store.path)), "controller-" + basename(store.path) + ".pid");

export function controllerHolder(store: RunFileStore) {
  const pid = readIfPresent(lockPath(store))?.split(" ")[0];
  return pid ? "process " + pid : "another command";
}

// Separate from the run's own CAS lock. A controller can write several receipts
// while a host effect is outstanding, but a successor must not pass it.
export async function withControl<T>(store: RunFileStore, before: string | undefined,
  busy: T, action: () => Promise<T> | T): Promise<T> {
  const path = lockPath(store);
  mkdirSync(dirname(path), { recursive: true });
  const previous = readIfPresent(path);
  if (previous) {
    const pid = Number(previous.split(" ")[0]);
    if (!Number.isSafeInteger(pid) || pid < 1 || probeProcess(pid) !== "gone" || !removeIfUnchanged(path, previous)) return busy;
  }
  const id = crypto.randomUUID();
  const token = process.pid + " " + id;
  if (!createExclusive(path, token, id)) return busy;
  try {
    if (store.read() !== before) return busy;
    return await observeControl(store, before, action);
  } finally { removeIfUnchanged(path, token); }
}

export function controllerProblem(text: string, deps: CrewDeps, token?: string) {
  const run = parseRunFile(text);
  const own = ownSessionId(deps.env);
  if (run.handedOff) return changed;
  if (!own || own !== run.overseer) return "Overseer: " + (run.overseer ?? "unknown") + " · " + changed;
  if (run.controllerMachine && run.controllerMachine !== deps.machine?.host) return "Crew belongs to another machine";
  if ((token !== undefined || run.transferred) && token !== controllerToken(text)) return changed;
}

// Named setup and board admission contend only for this target. The board
// keeps its own run guard and never borrows the named controller's authority.
export async function inRunScope<T>(root: string, deps: CrewDeps, text: string, target: string,
  refused: T, act: () => Promise<T>): Promise<T> {
  const run = parseRunFile(text);
  if (!SPEC_NAME.test(target)) return refused;
  if (run.spec) return run.spec === target ? act() : refused;
  const named = runFileStore(root, deps.runner, target);
  if (!named.ok) return refused;
  const saved = named.value.read();
  if (saved !== undefined && parseRunFile(saved).state !== "finished") return refused;
  return withControl(named.value, saved, refused, act);
}
