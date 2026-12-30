import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prClaimId } from "../claims/pr-claim";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import { findSpecs } from "../core/spec-folders";
import { readSpecFields, standingShip } from "../graph/spec-fields";
import { freshTreeNotes, placeForLaunch, type PlaceFn } from "../launch/place-for-launch";
import { readPlansAt, type PlanSource } from "../plan/read-plans";
import { loadSettings } from "../playbook/settings";
import { laneSpecBranch, specLayout } from "../pr/groups";
import { layoutIn } from "../pr/load-layout";
import { workTreeName } from "../trees/naming";
import { renderPlacement } from "../trees/render-placement";
import { uncommitted } from "../workspaces/changes";
import { renderBrief, type BriefRequest } from "./brief";
import type { CrewDeps } from "./deps";
import { traitsOf } from "./host-traits";
import { recreatedNotice, unsavedNotice } from "./left-work";
import { neededCodeNotes, neededWork } from "./needed-code";
import type { LandedWorld } from "./read-landed-work";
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

export async function placeWorker(deps: Deps, work: Work & Pick<Worker, "host" | "cloud"> & { runner: string }, place: PlaceFn): Promise<Result<PlacedWorker>> {
  const { kind, spec, target } = work;
  const placed = await placeForLaunch({ subCommand: kind, spec, target, onlyFor: work.runner }, place);
  if (!placed.ok) return placed;
  const { path: tree, branch } = placed.value;
  const edits = work.cloud ? undefined : uncommitted(gitAt(tree, deps.runner));
  if (edits && !edits.ok) return edits;
  const placement = renderPlacement(placed);
  const notes = [...freshTreeNotes(placement), recreatedNotice(placed.value), edits && unsavedNotice(edits.value.paths)].filter((note) => note !== undefined);
  const found: PlacedWorker = { tree, branch, placement, notes };
  if (!traitsOf(work).needsHead && !(kind === "execute" && existsSync(join(tree, ".git")))) return { ok: true, value: found };
  const head = gitAt(tree, deps.runner).out(["rev-parse", "HEAD"]);
  if (!head.ok) return { ok: false, reason: "missing worker commit" };
  const tasksKnown = kind === "execute" && existsSync(tree) && !(placed.value.kind === "added" && placed.value.offline);
  const plans = tasksKnown ? readPlansAt(tree, deps, deps.now()) : undefined;
  // As its claim will find it on the remote.
  const progress = plans && phaseProgress(plans.published ?? plans, spec, target);
  return { ok: true, value: { ...found, head: head.value, ...(progress && { progress }) } };
}

export interface Assignment {
  overseer: string;
  hold: boolean;
  // Every task is done and only its commits are missing on the shared branch.
  mergeBack?: true;
  // Somebody was on it before this one.
  begunBefore?: boolean;
  notes: readonly string[];
  // What the person said that counts for this work.
  instructions: readonly string[];
}

// In a file too, because Claude reads its brief from one.
export function writeBrief(deps: Deps, folder: string, { kind, spec, target }: Work, { tree, branch, notes }: PlacedWorker, assignment: Assignment): { text: string; file: string } {
  const { overseer, hold, mergeBack, begunBefore, instructions } = assignment;
  const plans = existsSync(tree) ? readPlansAt(tree, deps, deps.now()) : undefined;
  const ship: BriefRequest["ship"] = hold ? { mode: "hold-for-review", from: "spec" } : plans && shipOf(tree, spec, plans);
  const layout = kind === "execute" && plans ? layoutIn(plans, tree, spec) : undefined;
  const specBranch = layout && laneSpecBranch(layout, branch), ownBranch = kind === "execute" && branch === workTreeName(spec, target).branch ? branch : undefined;
  const needed = ownBranch && plans ? neededCodeNotes(gitAt(tree, deps.runner), planWorld(plans, tree, spec, target), { spec, phase: target }) : [];
  const text = renderBrief({ overseer, spec, target: kind === "execute" ? { phase: target } : { group: target }, tree, ...(ship && { ship }), ...(specBranch && { specBranch }), ...(ownBranch && { ownBranch }),
    ...(mergeBack && { mergeBack }), ...(begunBefore && { begunBefore }), notes: [...assignment.notes, ...notes, ...needed], instructions });
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${spec}#${kind === "execute" ? target : prClaimId(target)}.md`);
  writeFileSync(file, text);
  return { text, file };
}

// The plans of this spec and of those its phase waits for, as this folder shows them.
function planWorld(plans: PlanSource, tree: string, spec: string, phase: string): LandedWorld {
  const stateOf = (name: string) => findSpecs(tree, name).slice(0, 1).map((folder) => [name, plans.state(folder)] as const);
  const own = stateOf(spec), state = own[0]?.[1], target = state?.phases.find(({ id }) => id === phase);
  const others = new Set(state && target ? neededWork(state, target).map((need) => need.spec) : []);
  others.delete(spec);
  const states = new Map([...own, ...[...others].flatMap(stateOf)]);
  return { plans, states, layouts: new Map([...states].map(([name, state]) => [name, specLayout(state, plans.joined(name)?.spec.specBranch)])),
    phaseTasks: (name, id) => plans.joined(name)?.phases.find((each) => each.id === id)?.tasks };
}

function shipOf(tree: string, spec: string, plans: PlanSource): BriefRequest["ship"] {
  const [folder] = findSpecs(tree, spec);
  const own = folder ? readSpecFields(folder.dir, plans.fields(spec)).meta.ship : undefined;
  return standingShip(own, loadSettings(tree).pr.ship);
}
