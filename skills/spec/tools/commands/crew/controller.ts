import { observeControl } from "../../crew/run-authority";
import { mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createExclusive, readIfPresent, removeIfUnchanged } from "../../claims/atomic-file";
import { isAlive } from "../../core/pid-file";
import { runFileStore, type CrewDeps, type RunFileStore } from "../../crew/deps";
import { controllerToken, parseRunFile } from "../../crew/run-state";
import { withControllerWrite } from "../../record/controller-write";
import { SPEC_NAME } from "../../launch/title";
import { ownSessionId } from "../../sessions/own";

export const changed = "Crew controller changed. Observe the selected run again.";

// Separate from the run's own CAS lock. A controller can write several receipts
// while a host effect is outstanding, but a successor must not pass it.
export async function withControl<T>(store: RunFileStore, before: string | undefined,
  busy: T, action: () => Promise<T> | T): Promise<T> {
  const dir = dirname(dirname(store.path));
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "controller-" + basename(store.path) + ".pid");
  const previous = readIfPresent(path);
  if (previous) {
    const pid = Number(previous.split(" ")[0]);
    if (!Number.isSafeInteger(pid) || pid < 1 || isAlive(pid) || !removeIfUnchanged(path, previous)) return busy;
  }
  const id = crypto.randomUUID();
  const token = process.pid + " " + id;
  if (!createExclusive(path, token, id)) return busy;
  try {
    if (store.read() !== before) return busy;
    const finish = observeControl(store, before);
    const result = await action();
    finish();
    return result;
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

// These are the only ordinary board operations the overseer performs for
// another phase. Independent commands and worker pickups keep their own actor.
export function directCrew(root: string, args: readonly string[], deps: CrewDeps,
  execute: (command: string[]) => Promise<string>) {
  const named = args[0] === "--spec";
  const spec = named ? args[1] : undefined;
  const [token, ...command] = args.slice(named ? 2 : 0);
  const [verb, action, name] = command;
  const target = verb === "ship" || verb === "spec-status" ? action : name;
  const allowed = verb === "ship" || verb === "spec-status" || (verb === "question" && action === "answer")
    || (verb === "phase" && ["set", "add", "split", "move", "task", "park", "unpark", "note"].includes(action ?? ""));
  if (!token || !allowed || !target || !SPEC_NAME.test(target) || (named && spec !== target)) return "crew direct: invalid target";
  const store = runFileStore(root, deps.runner, spec);
  if (!store.ok) return store.reason;
  const text = store.value.read();
  if (!text) return changed;
  const problem = controllerProblem(text, deps, token);
  if (problem) return problem;
  return withControl(store.value, text, changed, () => inRunScope(root, deps, text, target,
    "crew direct: target belongs to another run", () => withControllerWrite(token, () => execute(command))));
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
