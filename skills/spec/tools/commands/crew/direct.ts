import { runFileStore, type CrewDeps, type RunFileStore } from "../../crew/deps";
import { SPEC_NAME } from "../../launch/title";
import { readPlansAt } from "../../plan/read-plans";
import { revisionScope } from "../../plan/revision/scope";
import { withControllerWrite } from "../../record/controller-write";
import { ownSessionId } from "../../sessions/own";
import { changed, controllerProblem, inRunScope, withControl } from "../../crew/controller";
import { boardCrewOn } from "./overseer";

const BEFORE_START = "--before-start";

// These are the only ordinary board operations the overseer performs for
// another phase. Independent commands and worker pickups keep their own actor.
export function directCrew(root: string, args: readonly string[], deps: CrewDeps,
  execute: (command: string[]) => Promise<string>) {
  const named = args[0] === "--spec";
  const spec = named ? args[1] : undefined;
  const [token, ...command] = args.slice(named ? 2 : 0);
  const [verb, action, name] = command;
  const target = verb === "ship" || verb === "spec-status" ? action : name;
  const plan = named && revisionScope("update", [spec ?? ""], command);
  const allowed = plan || verb === "ship" || verb === "spec-status" || (verb === "question" && action === "answer")
    || (verb === "phase" && ["set", "add", "split", "move", "task", "park", "unpark", "note"].includes(action ?? ""));
  if (!token || !allowed || !target || !SPEC_NAME.test(target) || (named && spec !== target)) return "crew direct: invalid target";
  const store = runFileStore(root, deps.runner, spec);
  if (!store.ok) return store.reason;
  const text = store.value.read();
  if (token === BEFORE_START) return plan ? beforeStart(root, target, store.value, text, deps, () => execute(command)) : "crew direct: before the start only plan show and plan revise run";
  if (!text) return changed;
  const problem = controllerProblem(text, deps, token);
  if (problem) return problem;
  return withControl(store.value, text, changed, () => inRunScope(root, deps, text, target,
    "crew direct: target belongs to another run", () => withControllerWrite(token, () => execute(command))));
}

// A named setup has no controller yet. It takes the same lock and ownership check as crew start, so a run that begins
// meanwhile, here or on another machine, keeps its plan.
function beforeStart(root: string, spec: string, store: RunFileStore, text: string | undefined, deps: CrewDeps, act: () => Promise<string>) {
  if (text !== undefined) return "crew direct: this crew already has a run; use its controller";
  return withControl(store, undefined, changed, async () => {
    const own = ownSessionId(deps.env);
    if (!own) return "crew direct: cannot identify the calling overseer";
    const board = await boardCrewOn(root, deps, spec);
    if (board) return board.replace("crew start:", "crew direct:");
    if (readPlansAt(root, deps, deps.now()).joined(spec)?.spec.specBranch)
      return "crew direct: " + spec + " was already started; take over its run with crew start";
    return withControllerWrite("setup by " + own, act);
  });
}
