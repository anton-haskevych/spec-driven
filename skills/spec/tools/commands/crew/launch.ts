import { controllerProblem } from "../../crew/controller";
import { executionDeps } from "./runtime";
import { parseArgs } from "node:util";
import type { Result } from "../../core/result";
import { runFileStore, type CrewDeps } from "../../crew/deps";
import { specRun } from "../../crew/scope";
import { launchCrewSession, type CrewLaunchRequest } from "./launch-session";
import type { PlaceFn } from "../../launch/place-for-launch";
import { placeTree } from "../../trees/place";
import { placeDepsFor } from "../../trees/place-system";
import { systemPlaceDeps } from "../trees";

export const CREW_LAUNCH_USAGE = "crew launch execute <spec> <phase> | crew launch babysit <spec> <group> [hold] [--review <id>] [--note <text>]…";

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

export function parseLaunch(args: readonly string[]): Result<CrewLaunchRequest> & { controller?: string } {
  const usage = { ok: false as const, reason: `usage: ${CREW_LAUNCH_USAGE}` };
  let parsed;
  try {
    parsed = parseArgs({ args: [...args], options: { controller: { type: "string" }, note: { type: "string", multiple: true }, review: { type: "string" } }, allowPositionals: true, strict: true });
  } catch {
    return usage;
  }
  const [subCommand, spec, target, ...extra] = parsed.positionals;
  if ((subCommand !== "execute" && subCommand !== "babysit") || !spec || !target) return usage;
  const hold = subCommand === "babysit" && extra.length === 1 && extra[0] === "hold";
  if (extra.length > 0 && !hold) return usage;
  const { review } = parsed.values;
  if (review !== undefined && (subCommand !== "babysit" || !/^[1-9]\d*$/.test(review))) return usage;
  return { ok: true, controller: parsed.values.controller, value: { subCommand, spec, target, hold, notes: parsed.values.note ?? [], ...(review && { review: Number(review) }) } };
}
