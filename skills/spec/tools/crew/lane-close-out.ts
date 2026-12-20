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
import { prClaimId } from "../claims/pr-claim";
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

export function sharedLaneProblem(row: ReadyRow, world: LaneWorld, runner: Runner, projectDir?: string, placed?: string) {
  const layout = world.layouts?.get(row.spec);
  const group = row.prGroup && layout?.groups.get(row.prGroup);
  if (!layout || !row.prGroup || !group || group.base.kind !== "spec-branch") return;
  const phase = group.phases.find(p => p.id === row.phase);
  if (!phase) return;
  const target = placed ?? (row.target && "workspace" in row.target ? row.target.workspace : undefined);
  const prior = [];
  const branches = new Set([group.branch, group.base.branch]);
  const claims = new Set([phase.id, prClaimId(row.prGroup)]);
  const trees = new Map<string, string>();
  if (target) trees.set(group.branch, target);
  for (const [name, source] of layout.groups) {
    for (const other of source.phases) {
      if (!shareFiles(phase, other)) continue;
      const activity = world.joinedActivity?.get(rowKey({ spec: row.spec, phase: other.id }));
      if (!activity?.built) continue;
      if (source.base.kind !== "spec-branch" || source.base.branch !== group.base.branch || !other.done || other.pendingPush
        || activity.built.prGroup !== name || activity.tickedIn.length > 1 || activity.wipIn.length)
        return "unsettled shared work from phase " + other.id;
      const [path] = activity.tickedIn;
      if (path && trees.has(source.branch) && trees.get(source.branch) !== path) return "shared checkout changed";
      if (path) trees.set(source.branch, path);
      branches.add(source.branch);
      claims.add(other.id);
      claims.add(prClaimId(name));
      prior.push({ id: other.id, branch: source.branch });
    }
  }
  if (!prior.length) return;
  const root = projectDir ?? target;
  if (!root) return "shared checkout unavailable";
  const paths = new Set(trees.values());
  if (world.claims.some(({ claim }) => paths.has(claim.workspace) ||
    (claim.spec === row.spec && claims.has(claim.phase)))) return "shared work still claimed";
  const git = gitAt(root, runner);
  const refs = new Set([...branches].map(name => "refs/heads/" + name));
  const remote = git.out(["ls-remote", "--refs", "origin", ...refs, ...[...claims].map(id => claimRef(row.spec, id))], NETWORK);
  if (!remote.ok) return "cannot verify published shared branches";
  const tips = new Map<string, string>();
  for (const line of remote.value.split("\n")) {
    const [sha, ref, extra] = line.split("\t");
    if (!sha || !fullCommit(sha) || !ref || extra !== undefined || !refs.delete(ref)) return "shared claim or unexpected branch evidence";
    tips.set(ref.slice("refs/heads/".length), sha);
  }
  const base = tips.get(group.base.branch);
  if (!base) return "shared feature branch unavailable";
  let destination = tips.get(group.branch);
  for (const [branch, path] of trees) {
    if (hasUncommittedChanges(path, runner)) return "shared checkout has edits or is unreadable";
    const local = gitAt(path, runner);
    const current = local.out(["branch", "--show-current"]);
    const head = local.out(["rev-parse", "HEAD"]);
    if (!current.ok || current.value !== branch || !head.ok || !fullCommit(head.value)
      || head.value !== (tips.get(branch) ?? (branch === group.branch ? base : undefined))) return "shared checkout changed";
    if (branch === group.branch) destination = head.value;
  }
  const contains = (tip: string, commit: string) => tip === commit || git.out(["--no-replace-objects", "merge-base", "--is-ancestor", commit, tip]).ok;
  for (const source of prior) {
    const tip = tips.get(source.branch);
    if (!tip || !contains(base, tip)) return "phase " + source.id + " has not reached the shared feature branch";
    const tasks = world.phaseTasks?.(row.spec, source.id);
    const commits = new Set(tasks?.flatMap(t => recordedCommit([t]) ?? []));
    if (!commits.size || tasks?.some(t => t.unpushed || !t.done)) return "cannot verify shared work from phase " + source.id;
    for (const commit of commits) {
      if (!contains(tip, commit)) return "cannot verify shared work from phase " + source.id;
      if (destination && destination !== tip && !contains(destination, commit))
        return "target lane is missing shared work from phase " + source.id;
    }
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
