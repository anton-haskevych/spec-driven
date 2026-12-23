import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prClaimId } from "../claims/pr-claim";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import { findSpecs } from "../core/spec-folders";
import { readSpecFields } from "../graph/spec-fields";
import { freshTreeNotes, placeForLaunch, type PlaceFn } from "../launch/place-for-launch";
import { readLocalPlans } from "../plan/read-plans";
import { loadSettings } from "../playbook/settings";
import { laneSpecBranch } from "../pr/groups";
import { loadSpecLayout } from "../pr/load-layout";
import type { RuntimeId } from "../runtime/sessions";
import { renderPlacement } from "../trees/render-placement";
import { unsavedEdits } from "../trees/uncommitted";
import { renderBrief, type BriefRequest } from "./brief";
import type { CrewDeps } from "./deps";
import { recreatedNotice, unsavedNotice } from "./left-work";
import type { Worker } from "./rules/crews";
import { phaseProgress } from "./worker-progress";

// Gives a new worker its folder and writes down what it is told.

type Deps = Pick<CrewDeps, "runner" | "env" | "now">;
type Work = Pick<Worker, "kind" | "spec" | "target">;

export interface PlacedWorker {
  tree: string;
  branch: string;
  // Its commit and its phase's tasks as they stood before it began.
  head?: string;
  progress?: string;
  // What `trees place` would print.
  placement: string;
  // What the worker can't see for itself about its folder.
  notes: string[];
}

export async function placeWorker(deps: Deps, work: Work & { host: RuntimeId; runner: string }, place: PlaceFn): Promise<Result<PlacedWorker>> {
  const { kind, spec, target } = work;
  const placed = await placeForLaunch({ subCommand: kind, spec, target, onlyFor: work.runner }, place);
  if (!placed.ok) return placed;
  const { path: tree, branch } = placed.value;
  const edits = unsavedEdits(tree, deps.runner);
  if (!edits.ok) return edits;
  const placement = renderPlacement(placed);
  const notes = [...freshTreeNotes(placement), recreatedNotice(placed.value), unsavedNotice(edits.value.paths)].filter((note) => note !== undefined);
  const found: PlacedWorker = { tree, branch, placement, notes };
  if (work.host !== "codex" && !(kind === "execute" && existsSync(join(tree, ".git")))) return { ok: true, value: found };
  const head = gitAt(tree, deps.runner).out(["rev-parse", "HEAD"]);
  if (!head.ok) return { ok: false, reason: "missing worker commit" };
  const tasksKnown = kind === "execute" && existsSync(tree) && !(placed.value.kind === "added" && placed.value.offline);
  const progress = tasksKnown ? phaseProgress(readLocalPlans(tree, deps, deps.now()), spec, target) : undefined;
  return { ok: true, value: { ...found, head: head.value, ...(progress && { progress }) } };
}

export interface Assignment {
  overseer: string;
  hold: boolean;
  // Every task is done and only its commits are missing on the shared branch.
  mergeBack?: true;
  notes: readonly string[];
}

// In a file too, because Claude reads its brief from one.
export function writeBrief(deps: Deps, folder: string, { kind, spec, target }: Work, { tree, branch, notes }: PlacedWorker, assignment: Assignment): { text: string; file: string } {
  const { overseer, hold, mergeBack } = assignment;
  const ship: BriefRequest["ship"] = hold ? { mode: "hold-for-review", from: "spec" } : shipOf(tree, spec, deps);
  const specBranch = kind === "execute" ? laneIn(tree, spec, branch, deps) : undefined;
  const text = renderBrief({ overseer, spec, target: kind === "execute" ? { phase: target } : { group: target }, tree, ...(ship && { ship }), ...(specBranch && { specBranch }),
    ...(mergeBack && { mergeBack }), notes: [...assignment.notes, ...notes] });
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${spec}#${kind === "execute" ? target : prClaimId(target)}.md`);
  writeFileSync(file, text);
  return { text, file };
}

// From the placed folder: a new one is cut from origin's default branch, where `spec.ts ship` lands. The spec's own mode
// wins over the project's. For a spec on the board it is on the record, as last fetched.
function shipOf(tree: string, spec: string, deps: Deps): BriefRequest["ship"] {
  if (!existsSync(tree)) return undefined;
  const [folder] = findSpecs(tree, spec);
  const own = folder ? readSpecFields(folder.dir, readLocalPlans(tree, deps, deps.now()).fields(spec)).meta.ship : undefined;
  if (own) return { mode: own, from: "spec" };
  const fallback = loadSettings(tree).pr.ship;
  return fallback ? { mode: fallback, from: "settings" } : undefined;
}

// The record as last fetched names the spec branch of a lane.
function laneIn(tree: string, spec: string, branch: string, deps: Deps): string | undefined {
  const layout = existsSync(tree) ? loadSpecLayout(tree, deps.runner, spec, { from: "clone", now: deps.now() }) : undefined;
  return layout && laneSpecBranch(layout, branch);
}
