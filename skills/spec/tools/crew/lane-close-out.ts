import { gitAt, type Git } from "../core/git";
import type { Runner } from "../core/run";
import { NETWORK } from "../core/remote-push";
import { fullCommit } from "../core/commit";
import { hasUncommittedChanges } from "../trees/uncommitted";
import { shareFiles } from "../ready/ready-set";
import type { ReadyRow } from "../board/model";
import type { BoardInputs } from "../board/inputs";
import { rowKey } from "../board/phase-keys";
import { claimRef } from "../claims/remote-payload";
import type { LaunchTitle } from "../launch/title";
import type { Task } from "../plan/docs/phase-doc";
import { recordedCommit } from "../plan/docs/task-evidence";
import { laneSpecBranch, type SpecLayout } from "../pr/groups";
import { findCrewLine, type CrewLine } from "./crew-line";

// Spec-branch mode (crew tick): each spec's layout, and a phase's tasks as the record holds them.
export interface SpecBranchWorld {
  layouts?: ReadonlyMap<string, SpecLayout>;
  phaseTasks?: (spec: string, phase: string) => readonly Task[] | undefined;
}

type LaneWorld = SpecBranchWorld & Pick<BoardInputs, "claims"> & Partial<Pick<BoardInputs, "joinedActivity">>;

export function sharedLaneProblem(row: ReadyRow, world: LaneWorld, runner: Runner) {
  const group = row.prGroup && world.layouts?.get(row.spec)?.groups.get(row.prGroup);
  if (!group || group.base.kind !== "spec-branch" || !row.target || !("workspace" in row.target)) return;
  const phase = group.phases.find(p => p.id === row.phase);
  if (!phase) return;
  const previous = group.phases.filter(p => p.done && shareFiles(phase, p)
    && world.joinedActivity?.get(rowKey({ spec: row.spec, phase: p.id }))?.built);
  if (!previous.length) return;
  const tree = row.target.workspace;
  if (world.claims.some(({ claim }) => claim.workspace === tree ||
    (claim.spec === row.spec && previous.some(p => p.id === claim.phase)))) return "shared work still claimed";
  if (hasUncommittedChanges(tree, runner)) return "shared checkout has edits or is unreadable";
  const git = gitAt(tree, runner);
  const branch = git.out(["branch", "--show-current"]);
  const head = git.out(["rev-parse", "HEAD"]);
  if (!branch.ok || branch.value !== group.branch || !head.ok || !fullCommit(head.value))
    return "shared checkout changed";
  const lane = "refs/heads/" + group.branch, base = "refs/heads/" + group.base.branch;
  const claims = previous.map(p => claimRef(row.spec, p.id));
  const remote = git.out(["ls-remote", "--refs", "origin", lane, base, ...claims], NETWORK);
  const refs = remote.ok ? remote.value.split("\n") : [];
  const destination = refs.find(line => line.endsWith("\t" + base))?.split("\t")[0];
  const contains = (tip: string, commit: string) => git.out(["--no-replace-objects", "merge-base", "--is-ancestor", commit, tip]).ok;
  if (refs.length !== 2 || !refs.includes(head.value + "\t" + lane) || !destination || !fullCommit(destination)
    || !contains(destination, head.value)) return "shared checkout is not verified on both published branches";
  for (const prior of previous) {
    const tasks = world.phaseTasks?.(row.spec, prior.id);
    const work = tasks && recordedCommit(tasks);
    if (!work || tasks?.some(t => t.unpushed) || !contains(head.value, work))
      return "cannot verify shared work from phase " + prior.id;
  }
}

export interface LaneTarget {
  spec: string;
  lane: string;
  specBranch: string;
  // The commit the phase's last code tick pushed, from the record.
  recorded?: string;
  initialHead?: string;
}

export interface LaneFacts {
  mergedBack: boolean;
  handedOff: boolean;
  crewLine?: CrewLine;
}

export function laneTarget(title: LaunchTitle, branch: string, world: SpecBranchWorld): LaneTarget | undefined {
  const layout = world.layouts?.get(title.spec);
  const specBranch = layout && laneSpecBranch(layout, branch);
  if (!specBranch || !title.phase) return undefined;
  const recorded = recordedCommit(world.phaseTasks?.(title.spec, title.phase) ?? []);
  return { spec: title.spec, lane: branch, specBranch, ...(recorded ? { recorded } : {}) };
}

// Merged back means the recorded commit is in feat/<spec>, never HEAD == origin/<lane>: the docs snapshot merge
// moves HEAD past the lane's pushed name (ledger: principle-close-out-reads-the-record).
export function laneFacts(git: Git, target: LaneTarget, launchedAt: string, lastTurn: string): LaneFacts {
  const fetched = git.run(["fetch", "-q", "origin", target.lane, target.specBranch]).code === 0;
  const mergedBack = fetched && nothingOnlyHere(git) && (target.recorded === undefined || git.run(["merge-base", "--is-ancestor", target.recorded, `origin/${target.specBranch}`]).code === 0)
    && laneCommitsIn(git, target);
  const handoff = git.out(["log", ...(target.initialHead ? ["--first-parent", "^" + target.initialHead] : []), `origin/${target.lane}`, `--since=${launchedAt}`, `--grep=^\\[handoff\\] ${target.spec}`, "--format=%B", "-1"]);
  const body = handoff.ok ? handoff.value : "";
  const crewLine = findCrewLine(lastTurn) ?? findCrewLine(body);
  return { mergedBack, handedOff: body !== "", ...(crewLine ? { crewLine } : {}) };
}

// A commit the worker made that no origin branch has is unpushed work, whatever the record says. Merges are
// left out: the docs snapshot merge stays local by design, and what it brings is on origin/<default>.
function nothingOnlyHere(git: Git): boolean {
  const only = git.out(["rev-list", "--no-merges", "HEAD", "--not", "--remotes=origin"]);
  return only.ok && only.value.trim() === "";
}

// A handoff can follow the last tick. Check that every commit the lane made itself
// is in feat/<spec>. First parent, no merges: the docs snapshot merge and main's commits it brings are not the lane's.
function laneCommitsIn(git: Git, target: LaneTarget): boolean {
  const left = git.out(["rev-list", "--first-parent", "--no-merges", `origin/${target.lane}`, `^origin/${target.specBranch}`]);
  return left.ok && left.value.trim() === "";
}
