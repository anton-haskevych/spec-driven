import { workerHosts } from "./worker-hosts";
import { hostname } from "node:os";
import { parseArgs } from "node:util";
import { changeIfUnchanged, createExclusive, readIfPresent, removeIfUnchanged } from "../../claims/atomic-file";
import { runFileStore, systemCrewDeps, type CrewDeps, type RunFileStore } from "../../crew/deps";
import { controllerToken, handOffController, parseRunFile, withState } from "../../crew/run-state";
import { pauseFile, pendingPause, pauseIdentity } from "../../crew/run-authority";
import { setFrontmatterLine } from "../../core/frontmatter-patch";
import { awaitAdmission, contention, yieldWriter } from "../../workspaces/admission";
import { SPEC_NAME } from "../../launch/title";
import { changed, controllerProblem, withControl } from "../../crew/controller";

type Transition = "pause" | "resume" | "handoff";

function transition(store: RunFileStore, before: string, action: Transition, deps: CrewDeps) {
  const run = parseRunFile(before);
  const state = action === "resume" ? "running" : "stood-down";
  const revoked = setFrontmatterLine(before, "scheduling-revision", crypto.randomUUID());
  if (revoked.kind !== "ok") return changed;
  const next = action === "handoff" ? handOffController(revoked.text, run.overseer!, deps.machine?.host ?? hostname())
    : withState(action === "pause" ? revoked.text : before, state);
  if (!next || parseRunFile(next).state !== state || !changeIfUnchanged(store.path, before, next)) return changed;
  if (action === "handoff") return "Crew: " + (run.spec ?? "board") + " handed off, still paused";
  return "Controller: " + controllerToken(next) + "\nCrew: " + (run.spec ?? "board") + " " + state;
}

export async function setPaused(root: string, action: Transition, args: readonly string[], deps: CrewDeps = systemCrewDeps(workerHosts)) {
  const usage = "usage: crew " + action + " [--spec <spec>] --controller <revision>";
  let values;
  try {
    values = parseArgs({ args: [...args], options: { spec: { type: "string" }, controller: { type: "string" } } }).values;
  } catch { return usage; }
  const { spec, controller } = values;
  if (!controller || (spec !== undefined && !SPEC_NAME.test(spec))) return usage;
  const selected = runFileStore(root, deps.runner, spec);
  if (!selected.ok) return selected.reason;
  const store = selected.value;
  const before = store.read();
  if (!before) return changed;
  const problem = controllerProblem(before, deps, controller);
  if (problem) return problem;
  const run = parseRunFile(before);
  if (run.spec !== spec || !["running", "paused", "stood-down"].includes(run.state ?? "")) return changed;
  const intent = pauseIdentity(before);
  const path = pauseFile(store);
  if (action !== "resume" && !createExclusive(path, intent, crypto.randomUUID()) && readIfPresent(path) !== intent) return changed;
  const result = await awaitAdmission<string>("crew " + action, async () => {
    const current = store.read();
    if (!current || pauseIdentity(current) !== intent || controllerProblem(current, deps, controller)) return { ok: true, value: changed };
    return withControl<import("../../core/result").Result<string>>(store, current, contention("controller busy"), () => {
      const prior = readIfPresent(path);
      if (action === "resume" && prior && prior !== intent && /^[a-f0-9]{64}$/.test(prior))
        removeIfUnchanged(path, prior);
      if (action === "resume" && pendingPause(store, current)) return { ok: true, value: "Crew: pending pause. Finish pausing before resume." };
      const value = transition(store, current, action, deps);
      if (action !== "resume" && value !== changed) removeIfUnchanged(path, intent);
      return { ok: true, value };
    });
  }, yieldWriter, 60000);
  return result.ok ? result.value : result.reason;
}
