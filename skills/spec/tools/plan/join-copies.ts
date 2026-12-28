import { basename, relative } from "node:path";
import type { Git } from "../core/git";
import type { Result } from "../core/result";
import type { AsyncRunner } from "../core/run";
import { committedDocs } from "../core/spec-docs";
import { findSpecs } from "../core/spec-folders";
import { loadSpecStateFromFiles, type SpecState } from "../core/spec-state";
import { filesAt } from "../mainline/committed-files";
import { readPlanChanges, type PlanChanges } from "../workspaces/plan-changes";
import type { JoinCopy } from "./join";

function readBaseline(git: Git, commit: string, root: string, spec: string): Result<SpecState> {
  const files = filesAt(git, commit, root);
  if (!files.ok) return { ok: false, reason: `Cannot read ${root} at ${commit}: ${files.reason}` };
  const [folder] = committedDocs(commit, files.value).named(spec);
  if (!folder) return { ok: false, reason: `Missing ${root}/CLAUDE.md at ${commit}` };
  const state = loadSpecStateFromFiles(folder);
  const missing = state.phases.find(phase => phase.entry === undefined);
  if (missing) return { ok: false, reason: `Missing ${root}/${missing.pointer} at ${commit}` };
  return { ok: true, value: state };
}

function readCopy(change: PlanChanges, spec: string, baseline?: SpecState): Result<JoinCopy> {
  const { path, head } = change.workspace;
  const folders = findSpecs(path, spec);
  const [folder] = folders;
  if (!folder || folders.length !== 1) return { ok: false, reason: `Expected one copy of ${spec} in ${path}, found ${folders.length}` };
  const root = relative(path, folder.dir);
  const state = loadSpecStateFromFiles(folder);
  const removed = baseline?.phases.find(old => !state.phases.some(phase => phase.id === old.id && phase.pointer === old.pointer));
  if (removed) return { ok: false, reason: `Unresolved deletion of ${root}/${removed.pointer} in ${path}` };
  return { ok: true, value: { tree: basename(path), head, state, baseline } };
}

export async function readTreeCopies(git: Git, runner: AsyncRunner, main: string, scope: { spec: string; published: string },
  landed?: (head: string) => boolean): Promise<Result<JoinCopy[]>> {
  const scanned = await readPlanChanges(git, runner, main, scope);
  if (!scanned.ok) return scanned;
  const copies: JoinCopy[] = [];
  const known = new Map<string, SpecState>();
  for (const change of scanned.value.trees) {
    const { workspace, edited, committed } = change;
    if (!edited.length && !committed.length) continue;
    const covered = committed.length && landed?.(workspace.head);
    if (covered && !edited.length) continue;
    const commit = covered ? workspace.head : change.baseline;
    const roots = covered ? change.current : change.before;
    if (roots.length > 1) return { ok: false, reason: `Multiple copies of ${scope.spec} at ${commit}` };
    let baseline = known.get(commit);
    if (!baseline && roots[0]) {
      const read = readBaseline(git, commit, roots[0], scope.spec);
      if (!read.ok) return read;
      baseline = read.value;
      known.set(commit, baseline);
    }
    try {
      const copy = readCopy(change, scope.spec, baseline);
      if (!copy.ok) return copy;
      copies.push(copy.value);
    } catch (error) {
      return { ok: false, reason: `Cannot read ${scope.spec} in ${workspace.path}: ${error}` };
    }
  }
  return { ok: true, value: copies };
}
