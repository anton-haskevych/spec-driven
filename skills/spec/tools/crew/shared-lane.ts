import { phaseFinished } from "../core/spec-state";
import { gitAt } from "../core/git";
import { networkGit } from "../core/remote-git";
import type { Runner } from "../core/run";
import { NETWORK } from "../core/remote-push";
import { fullCommit } from "../core/commit";
import { uncommitted } from "../workspaces/changes";
import { shareFiles } from "../ready/ready-set";
import type { ReadyRow } from "../board/model";
import type { BoardInputs } from "../board/inputs";
import { rowKey } from "../core/row-key";
import { claimRef } from "../claims/remote-payload";
import { prClaimId } from "../claims/pr-claim";
import { uncoveredTasks } from "../plan/delivery-history";
import type { PlanSource } from "../plan/read-plans";
import type { Task } from "../plan/docs/phase-doc";
import { recordedCommit } from "../plan/docs/task-evidence";
import type { SpecLayout } from "../pr/groups";
import { containsCommit } from "./read-landed-work";

interface LaneWorld extends Pick<BoardInputs, "claims">, Partial<Pick<BoardInputs, "joinedActivity">> {
  layouts?: ReadonlyMap<string, SpecLayout>;
  plans?: PlanSource;
  phaseTasks?: (spec: string, phase: string) => readonly Task[] | undefined;
}

// `own` says that this phase's own ended worker left the folder. Its edits and unpushed commits are what goes on.
export function sharedLaneProblem(row: ReadyRow, world: LaneWorld, runner: Runner, projectDir?: string, placed?: string,
  own: (path: string, head: string) => boolean = () => false) {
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
      if (source.base.kind !== "spec-branch" || source.base.branch !== group.base.branch || !phaseFinished(other)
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
  const remote = networkGit(git).out(["ls-remote", "--refs", "origin", ...refs, ...[...claims].map(id => claimRef(row.spec, id))], NETWORK);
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
    const local = gitAt(path, runner);
    const current = local.out(["branch", "--show-current"]);
    const head = local.out(["rev-parse", "HEAD"]);
    const continues = branch === group.branch && head.ok && own(path, head.value);
    const edits = uncommitted(gitAt(path, runner));
    if (!edits.ok || (edits.value.paths.length && !continues)) return "shared checkout has edits or is unreadable";
    if (!current.ok || current.value !== branch || !head.ok || !fullCommit(head.value)
      || !continues && head.value !== (tips.get(branch) ?? (branch === group.branch ? base : undefined))) return "shared checkout changed";
    if (branch === group.branch) destination = head.value;
  }
  const contains = (tip: string, commit: string) => containsCommit(git, tip, commit);
  for (const source of prior) {
    const tip = tips.get(source.branch);
    if (!tip || !contains(base, tip)) return "phase " + source.id + " has not reached the shared feature branch";
    const doc = world.plans?.joined(row.spec)?.phases.find(p => p.id === source.id);
    const tasks = doc ? uncoveredTasks(doc) : world.phaseTasks?.(row.spec, source.id);
    const commits = new Set(tasks?.flatMap(t => recordedCommit([t]) ?? []));
    if (!commits.size || tasks?.some(t => t.unpushed || !t.done)) return "cannot verify shared work from phase " + source.id;
    for (const commit of commits) {
      if (!contains(tip, commit)) return "cannot verify shared work from phase " + source.id;
      if (destination && destination !== tip && !contains(destination, commit))
        return "target lane is missing shared work from phase " + source.id;
    }
  }
}
