import { gitAt, type Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import type { Runner } from "../core/run";
import type { SpecState } from "../core/spec-state";
import { parseRef } from "../graph/relations";
import { phaseMerged, phaseShipped, uncoveredTasks } from "../plan/delivery-history";
import { DEFAULT_PR_GROUP } from "../plan/docs/default-pr-group";
import type { Task } from "../plan/docs/phase-doc";
import { recordedCommit } from "../plan/docs/task-evidence";
import type { PlanSource } from "../plan/read-plans";
import type { Unread } from "../runtime/liveness";
import type { SpecLayout } from "../pr/groups";
import { originTip, pinDefault } from "../publish/snapshot";
import { hasLanded, unlandedPhases, type LandedWork, type OnBranch, type PhaseCommits, type ReachedCommits, type UnlandedPhase } from "./landed-work";
import type { ReleasedLaunch } from "./launch-released";
import type { Pick } from "./pick";

export interface LandedWorld {
  states: ReadonlyMap<string, SpecState>;
  layouts: ReadonlyMap<string, SpecLayout>;
  phaseTasks?: (spec: string, phase: string) => readonly Task[] | undefined;
  plans?: PlanSource;
}

interface LaunchHistory {
  released: readonly ReleasedLaunch[];
  // Launches still listed, though their worker and reservation are gone.
  listed?: readonly Pick[];
}

// The only containment question. A failed command also answers "no" here.
export function containsCommit(git: Git, tip: string, commit: string): boolean {
  return tip === commit || containment(git, tip, commit) === 0;
}

// "unknown": this clone lacks one of the two.
export function contains(git: Git, tip: string, commit: string): boolean | "unknown" {
  const code = containment(git, tip, commit);
  return code === 0 || (code === 1 ? false : "unknown");
}

function containment(git: Git, tip: string, commit: string): number {
  return git.run(["--no-replace-objects", "merge-base", "--is-ancestor", commit, tip]).code;
}

// Origin is asked only once a commit has to be found, so old plans without recorded commits cost nothing.
// `released`: heads of merged PRs. A lane that goes on after a squash still has that history.
export function reachedOn(git: Git, branch: string, released: readonly string[] = []): ReachedCommits {
  let shared: ReturnType<typeof sharedBranch> | undefined;
  const known = new Map<string, OnBranch>();
  const gone = (sha: string) => ({ unread: "commit " + sha + " is not in this clone" });
  const commit = (sha: string) => {
    const { tip, missing } = shared ??= sharedBranch(git, branch);
    if (tip === undefined) return missing;
    const code = containment(git, tip, sha);
    if (code === 0) return true;
    return code === 1 ? missing : gone(sha);
  };
  const memo = (sha: string) => {
    const answer = known.get(sha) ?? commit(sha);
    known.set(sha, answer);
    return answer;
  };
  return {
    commit: memo,
    // A snapshot of the docs stays local as a merge, so only commits made on the lane itself count. The launch's
    // first commit is no limit: it can already hold an earlier worker's unmerged fix.
    launch(endHead) {
      const whole = memo(endHead);
      const { tip, missing } = shared ??= sharedBranch(git, branch);
      if (whole === true || tip === undefined) return whole;
      const own = git.out(["--no-replace-objects", "rev-list", "--first-parent", "--no-merges", endHead, "^" + tip, ...released.filter(head => containment(git, head, head) === 0).map(head => "^" + head)]);
      if (!own.ok) return gone(endHead);
      return own.value === "" ? true : missing;
    },
  };
}

// An old copy of the branch can miss commits but never invent them, so its "yes" still counts after a failed read.
function sharedBranch(git: Git, branch: string): { tip?: string; missing: false | Unread } {
  const pinned = pinDefault(git, branch, NETWORK);
  if (pinned.ok) return { tip: pinned.value, missing: false };
  const old = originTip(git, branch);
  return { ...(old.ok && { tip: old.value }), missing: { unread: "cannot read " + branch + " on origin (" + pinned.reason + ")" } };
}

// Where the last closed launch of a phase ended. For one that only has a row left, the published lane is all there is.
export function lastLaunch(world: LandedWorld, work: Pick, { released, listed = [] }: LaunchHistory, git: Git): PhaseCommits["closed"] {
  const facts = released.flatMap(({ fact }) => fact?.target.kind === "execute" && fact.target.spec === work.spec && fact.target.id === work.phase ? [fact] : []);
  const newest = facts.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  if (newest) return newest.endHead ? { endHead: newest.endHead } : {};
  if (!listed.some(row => row.spec === work.spec && row.phase === work.phase)) return;
  const lane = groupOf(world, work.spec, work.phase)?.[1].branch;
  const tip = lane === undefined ? undefined : originTip(git, lane);
  return tip?.ok ? { endHead: tip.value } : {};
}

function groupOf(world: LandedWorld, spec: string, phase: string) {
  return [...world.layouts.get(spec)?.groups ?? []].find(([, group]) => group.phases.some(p => p.id === phase));
}

export function phaseCommits(world: LandedWorld, work: Pick, closed: PhaseCommits["closed"]): PhaseCommits | undefined {
  const phase = world.states.get(work.spec)?.phases.find(p => p.id === work.phase);
  if (!phase) return;
  const [name, group] = groupOf(world, work.spec, work.phase) ?? [];
  const delivery = group?.base.kind === "spec-branch" ? DEFAULT_PR_GROUP : name;
  const plans = world.plans?.published ?? world.plans;
  const prs = plans?.prs(work.spec) ?? [];
  const recorded = plans?.joined(work.spec)?.phases.find(p => p.id === work.phase);
  const tasks = world.phaseTasks?.(work.spec, work.phase) ?? [];
  // Work an earlier release carried isn't looked for again: a squash left its commits on no branch.
  const waiting = recorded ? new Set(uncoveredTasks(recorded).map(({ id }) => id)) : undefined;
  // Each of these is enough. A lane that isn't open again keeps its merged document next to the new shared PR's.
  const shipped = !phase.code || phase.deployed || prs.some(pr => pr.group === delivery && pr.state === "merged")
    || (recorded !== undefined && (phaseMerged(recorded) || phaseShipped(recorded, prs)));
  return { ...work, done: phase.done, unpushed: !!phase.pendingPush || tasks.some(task => task.unpushed),
    shipped,
    recorded: tasks.filter(task => !waiting || waiting.has(task.id)).flatMap(task => recordedCommit([task]) ?? []), ...(closed && { closed }) };
}

function releasedHeads(world: LandedWorld, spec: string): string[] {
  const phases = (world.plans?.published ?? world.plans)?.joined(spec)?.phases ?? [];
  return [...new Set(phases.flatMap(phase => phase.merges ?? []).map(({ head }) => head))];
}

// Where a phase's work has to arrive: the shared branch for a lane, else its own PR branch.
export function destinationOf(world: LandedWorld, { spec, phase }: Pick): string | undefined {
  const group = groupOf(world, spec, phase)?.[1];
  return group?.base.kind === "spec-branch" ? group.base.branch : group?.branch;
}

const unread = (reason: string): LandedWork => ({ kind: "unknown", reason });

// Dependents of a lane start from the shared branch, so they alone need to know that work landed there.
export function sharesLane(world: LandedWorld, { spec, phase }: Pick): boolean {
  return groupOf(world, spec, phase)?.[1].base.kind === "spec-branch";
}

export function phaseLanded(world: LandedWorld, work: Pick, closed: PhaseCommits["closed"], root: string, runner: Runner): LandedWork {
  const commits = phaseCommits(world, work, closed);
  if (!commits) return unread("the board does not show this phase");
  if (!commits.done || commits.unpushed || commits.shipped) return hasLanded(commits, { commit: () => true, launch: () => true });
  const branch = destinationOf(world, work);
  return branch ? hasLanded(commits, reachedOn(gitAt(root, runner), branch, releasedHeads(world, work.spec))) : unread("its PR group has no branch");
}

// These specs and the ones their phases need. Only a lane can be done before its work is shared.
export function unlandedWork(world: LandedWorld, specs: Iterable<string>, history: LaunchHistory, root: string, runner: Runner): UnlandedPhase[] {
  const wanted = new Set(specs);
  for (const spec of [...wanted]) {
    for (const { edges } of world.states.get(spec)?.phases ?? [])
      for (const ref of edges.needs) wanted.add(parseRef(ref).target);
  }
  const git = gitAt(root, runner);
  return [...wanted].flatMap(spec => {
    const layout = world.layouts.get(spec);
    if (!layout?.finalPr) return [];
    const phases = layout.finalPr.phases.flatMap(({ id }) => {
      const work = { spec, phase: id };
      const commits = phaseCommits(world, work, lastLaunch(world, work, history, git));
      return commits?.done && !commits.shipped ? [commits] : [];
    });
    return phases.length ? unlandedPhases(phases, reachedOn(git, layout.finalPr.head, releasedHeads(world, spec))) : [];
  });
}
