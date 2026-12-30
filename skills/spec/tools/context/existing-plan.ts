import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { findSpecs } from "../core/spec-folders";
import { readPlansAt, type PlanReadDeps } from "../plan/read-plans";
import type { ContextRequest } from "./request";

const WHERE_TO_GO_ON: Record<string, (name: string) => string> = {
  prep: (name) => `Use /spec ${name} to resume or /spec ${name} review.`,
  create: (name) => `Use /spec ${name} to resume, or remove the folder first.`,
};

// Prep and create start a plan. More words than a name may describe a new one, and then the guide has to look.
export function existingPlanRefusal(project: string, { mode, name, hint }: ContextRequest, deps: PlanReadDeps, now: Date): string | undefined {
  const goOn = WHERE_TO_GO_ON[mode];
  if (!goOn || !name || hint) return;
  const folder = folderOfPlan(project, name, deps, now);
  return folder && `Spec '${name}' already exists at ${folder}/. ${goOn(name)}`;
}

function folderOfPlan(project: string, name: string, deps: PlanReadDeps, now: Date): string | undefined {
  const folders = findSpecs(project, name).map(({ dir }) => dir);
  const planned = folders.find((dir) => existsSync(join(dir, "progress.md")));
  if (planned) return relative(project, planned);
  // Phases without an index are a plan whose writing stopped. Create finishes it.
  if (folders.some((dir) => existsSync(join(dir, "phases")))) return;
  if (readPlansAt(project, deps, now).isJoined(name)) return folders[0] ? relative(project, folders[0]) : `docs/specs/${name}`;
}
