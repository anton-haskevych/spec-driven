import { hostname } from "node:os";
import { parseArgs } from "node:util";
import { changeIfUnchanged } from "../../claims/atomic-file";
import { runFileStore, systemCrewDeps, type CrewDeps } from "../../crew/deps";
import { controllerToken, handOffController, parseRunFile, withState } from "../../crew/run-state";
import { SPEC_NAME } from "../../launch/title";
import { changed, controllerProblem, withControl } from "./controller";

export function setPaused(root: string, action: "pause" | "resume" | "handoff", args: readonly string[], deps: CrewDeps = systemCrewDeps()) {
  const usage = "usage: crew " + action + " [--spec <spec>] --controller <revision>";
  let values;
  try {
    values = parseArgs({ args: [...args], options: { spec: { type: "string" }, controller: { type: "string" } } }).values;
  } catch { return usage; }
  const { spec, controller } = values;
  if (!controller || (spec !== undefined && !SPEC_NAME.test(spec))) return usage;
  const store = runFileStore(root, deps.runner, spec);
  if (!store.ok) return store.reason;
  const before = store.value.read();
  if (!before) return changed;
  const problem = controllerProblem(before, deps, controller);
  if (problem) return problem;
  const run = parseRunFile(before);
  if (run.spec !== spec || !["running", "paused", "stood-down"].includes(run.state ?? "")) return changed;
  return withControl(store.value, before, changed, () => {
    const state = action === "resume" ? "running" : "stood-down";
    const next = action === "handoff" ? handOffController(before, run.overseer!, deps.machine?.host ?? hostname()) : withState(before, state);
    if (!next || parseRunFile(next).state !== state || !changeIfUnchanged(store.value.path, before, next)) return changed;
    if (action === "handoff") return "Crew: " + (spec ?? "board") + " handed off, still paused";
    return "Controller: " + controllerToken(next) + "\nCrew: " + (spec ?? "board") + " " + state;
  });
}
