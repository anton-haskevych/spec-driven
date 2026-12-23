import { controllerProblem } from "../../crew/controller";
import { executionDeps } from "./runtime";
import { runFileStore, type CrewDeps } from "../../crew/deps";
import { specRun } from "../../crew/scope";
import { parseLaunch } from "./launch-request";
import { launchCrewSession } from "./launch-session";
import type { PlaceFn } from "../../launch/place-for-launch";
import { placeTree } from "../../trees/place";
import { placeDepsFor } from "../../trees/place-system";
import { systemPlaceDeps } from "../trees";

export async function crewLaunch(projectDir: string, args: readonly string[], deps: CrewDeps = executionDeps(), place?: PlaceFn): Promise<string> {
  const request = parseLaunch(args);
  if (!request.ok) return request.reason;
  // A forgotten --spec or a dead overseer can't misfile a worker: an open spec run always takes it.
  const run = specRun(projectDir, deps.runner, request.value.spec);
  if (!run.ok) return `crew launch: ${run.reason}`;
  const store = runFileStore(projectDir, deps.runner, run.value ? request.value.spec : undefined);
  if (!store.ok) return `crew launch: ${store.reason}`;
  const placeIt = place ?? deps.place ?? ((spec, phase, options) => placeTree({ spec, phase, ...options }, placeDepsFor(projectDir, systemPlaceDeps())));
  const text = store.value.read();
  if (text === undefined) return "crew launch: no run.md yet; run crew start first";
  const problem = controllerProblem(text, deps, request.controller);
  if (problem) return problem;
  return (await launchCrewSession(request.value, store.value, deps, placeIt, text)).text;
}
