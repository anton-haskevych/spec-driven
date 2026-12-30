import { existsSync } from "node:fs";
import { gitAt } from "../core/git";
import { hasCommit } from "../core/local-commits";
import type { Runner } from "../core/run";
import { resolveSpec } from "../core/spec-folders";
import { knownDefaultBranch } from "../mainline/default-branch";
import type { PrRow } from "../pr/checks/rollup";
import { uncommitted } from "../workspaces/changes";
import type { ClosedWork } from "./closed-work";
import { delivered } from "./completion";
import { offerAgain, unlandedReason, type LandedWork } from "./landed-work";
import { files } from "./left-work";
import { finishedLine } from "./finished-line";
import { ownPlacesHere } from "./own-place-landed";
import { phaseLanded, releasedHeads, type LandedWorld } from "./read-landed-work";
import { hasArrived } from "./rules/cloud-arrivals";
import { stopStatus, type Leaving } from "./rules/cloud-run";
import type { Worker } from "./rules/crews";

// What became of the work of a worker that ended, and the line its overseer reads about it.

export interface EndedWorld extends LandedWorld {
  prs?: readonly PrRow[];
}

// A phase whose spec is not on the board is read from the worker's own folder, where its boxes were ticked.
export function worldOf(world: EndedWorld, spec: string, cwd: string | undefined): LandedWorld {
  if (!world.plans || world.plans.joined(spec) || !cwd || !existsSync(cwd)) return world;
  const folder = resolveSpec(cwd, spec);
  return typeof folder === "string" ? world : { ...world, states: new Map(world.states).set(spec, world.plans.state(folder)) };
}

// A babysitter's work is its PR. Offering it again is the PR moment's job.
export function sitterLanded(world: EndedWorld, spec: string, group: string): LandedWork {
  const plans = world.plans?.published ?? world.plans;
  const pr = plans?.prs(spec)?.find(doc => doc.group.toLowerCase() === group.toLowerCase());
  if (!pr) return { kind: "unknown", reason: "the board has no PR for group " + group };
  return delivered(pr, world.prs ?? [], plans?.joined(spec)?.spec.ship) ? { kind: "landed" } : { kind: "unfinished", missing: "tasks" };
}

interface After {
  world: EndedWorld;
  root: string;
  runner: Runner;
  closed: Pick<ClosedWork, "stopped">;
  // The last thing it said, and why its session could not be removed from its host's list.
  words?: string;
  listed?: string;
}

export function endLine(worker: Worker, { world, root, runner, closed, words, listed }: After): string {
  const { kind, spec, target, title, cwd, leftWhy = "ended", closing = {} } = worker;
  if (closing.declined) return `${title} was not sent. ${leftWhy} Waiting for a retry or return.`;
  if (worker.state !== "ended") return `${title} came to nothing: ${leftWhy}.`;
  const landed = kind === "babysit" ? sitterLanded(world, spec, target) : phaseLanded(worldOf(world, spec, cwd), { spec, phase: target }, closing, root, runner);
  const again = !(worker.cloud?.profile && worker.cloud.leaves?.why === "silent") && kind === "execute" && !closing.takenOver && offerAgain(landed, closing.stoodDown) && !closed.stopped({ spec, phase: target });
  if (worker.cloud?.leaves) return leftCloud(worker, worker.cloud.leaves.why, outcome(world, worker, landed, again), again) + (words?.trim() ? " Last words: " + words.trim().replace(/\s+/g, " ") : "");
  const told = closing.stoodDown && `told to stop before it claimed the phase, so it is not offered again. To start it: crew launch execute ${spec} ${target}`;
  const edits = cwd === undefined || !existsSync(cwd) ? undefined : uncommitted(gitAt(cwd, runner));
  const said = words?.trim().replace(/\s+/g, " ");
  const finished = kind === "execute" && landed.kind !== "unfinished" ? finishedWork(worker, world, landed, gitAt(root, runner)) : undefined;
  const parts = [...finished ? [finished] : [(again ? "Ready again: " : "Settled: ") + title, "worker " + leftWhy, outcome(world, worker, landed, again), told],
    edits && (edits.ok ? edits.value.paths.length > 0 && `${files(edits.value.paths.length)} with unsaved edits in ${cwd}` : `its folder ${cwd} can't be read (${edits.reason})`), listed].filter(Boolean);
  return parts.join(" · ") + "." + (said ? " Last words: " + said : "");
}

// Said from its tasks, also while the last of it is being sent, because an end is told once.
function finishedWork({ spec, target, cwd, closing }: Worker, world: EndedWorld, landed: LandedWork, git: ReturnType<typeof gitAt>): string | undefined {
  const { states, layouts } = worldOf(world, spec, cwd), layout = layouts.get(spec), place = layout?.ownPlaces.get(target);
  if (!layout || !place || !states.get(spec)?.phases.some(({ id, done }) => id === target && done)) return undefined;
  const here = ownPlacesHere(git)(place.branch);
  return finishedLine(git, { spec, layout, place, landed, tasks: world.phaseTasks?.(spec, target) ?? [], head: here.ok && here.value ? here.value.head : closing?.endHead },
    { main: knownDefaultBranch(git), mergedShared: releasedHeads(world, spec).filter((sha) => hasCommit(git, sha)) });
}

// Somebody closed its launch, though it may still run. So nothing here says that it ended.
function leftCloud(worker: Worker, why: Leaving["why"], progress: string, again: boolean): string {
  const title = `${worker.spec} ${worker.target}`, here = again ? `it goes on here (${progress})` : `it isn't started here by itself (${progress})`;
  const status = stopStatus(worker.cloud!.leaves!);
  switch (why) {
    case "stopped": return `Stopped tracking ${title} · ${status} · ${progress}. What it pushed is kept, and anything it pushes later stays on its own branch. To go on: crew launch execute ${title}.`;
    case "back": return `Back from the cloud: ${title}, and ${here}. ${status}.`;
    case "silent": return hasArrived(worker) ? `${title} went quiet in the cloud, so ${here}.` : `${title} never began in the cloud, so ${here}.`;
  }
}

function outcome(world: EndedWorld, { kind, spec, target }: Worker, landed: LandedWork, again: boolean): string {
  if (landed.kind === "landed") return "all work on origin";
  if (landed.kind === "unfinished" && landed.missing === "finish" && again) return "every task is done, but its documents are not on main or its branch is not on origin. The next worker only finishes";
  if (landed.kind === "unknown" || landed.missing !== "tasks")
    return again ? "its commits have not reached the shared branch. The next worker runs merge-back" : unlandedReason(spec, landed).replace(/\.$/, "");
  if (kind === "babysit") return "its PR is not delivered yet. The PR moment offers it again";
  const tasks = world.phaseTasks?.(spec, target) ?? [];
  return tasks.length ? `${tasks.filter(({ done }) => done).length} of ${tasks.length} tasks done` : "tasks still open";
}
